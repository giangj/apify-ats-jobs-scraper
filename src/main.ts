import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { Actor, log } from 'apify';
import { scrapeAtsBoard } from './atsScraper.js';
import { chargeEventSafe } from './billing.js';
import { createExpressApp, createMcpServer } from './mcpServer.js';

interface BatchActorInput {
    boards?: string[];
    maxJobsPerBoard?: number;
    keyword?: string;
    locationFilter?: string;
    remoteOnly?: boolean;
}

const useStdio =
    process.argv.includes('--stdio') ||
    process.env.MCP_TRANSPORT === 'stdio' ||
    (!process.env.APIFY_IS_AT_HOME &&
        !process.env.APIFY_TOKEN &&
        process.env.APIFY_META_ORIGIN !== 'STANDBY' &&
        process.env.MCP_SERVER_MODE !== '1' &&
        !process.stdin.isTTY &&
        !process.env.APIFY_LOCAL_STORAGE_DIR);

if (useStdio) {
    const mcpServer = createMcpServer();
    const transport = new StdioServerTransport();
    await mcpServer.connect(transport);
} else {
await Actor.init();

const isStandby =
    process.env.APIFY_META_ORIGIN === 'STANDBY' || process.env.MCP_SERVER_MODE === '1';

if (isStandby) {
    const app = createExpressApp();
    const port = process.env.APIFY_CONTAINER_PORT
        ? Number.parseInt(process.env.APIFY_CONTAINER_PORT, 10)
        : 3000;

    const server = app.listen(port, () => {
        log.info(`ats-jobs-scraper-mcp Standby MCP Server listening on port ${port} (/mcp)`);
    });

    const shutdown = () => {
        log.info('Shutting down Standby MCP Server...');
        server.close(() => process.exit(0));
    };

    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
} else {
    const input = (await Actor.getInput<BatchActorInput>()) ?? {};
    const boards = Array.from(
        new Set(
            (input.boards ?? ['https://jobs.ashbyhq.com/linear', 'https://boards.greenhouse.io/anthropic'])
                .map((b) => b.trim())
                .filter(Boolean),
        ),
    ).slice(0, 30);
    const maxJobsPerBoard = Math.min(500, Math.max(1, input.maxJobsPerBoard ?? 20));
    const keyword = input.keyword ?? '';
    const locationFilter = input.locationFilter ?? '';
    const remoteOnly = Boolean(input.remoteOnly);

    log.info(`Scanning ${boards.length} ATS board(s) (maxJobs=${maxJobsPerBoard}, remoteOnly=${remoteOnly})`);

    let idx = 0;
    const worker = async () => {
        while (idx < boards.length) {
            const current = boards[idx++];
            try {
                const res = await scrapeAtsBoard(current, {
                    maxJobsPerBoard,
                    keyword,
                    locationFilter,
                    remoteOnly,
                });
                await chargeEventSafe('board-scanned', 1);
                if (res.jobs.length > 0) {
                    await chargeEventSafe('job-extracted', res.jobs.length);
                    await Actor.pushData(res.jobs);
                }
                log.info(`Board ${res.summary.ats}:${res.summary.company} -> ${res.summary.matchedRoles}/${res.summary.totalOpenRoles} jobs`);
            } catch (error) {
                const message = error instanceof Error ? error.message : String(error);
                log.warning(`Failed board (not charged): ${current} -> ${message}`);
                await Actor.pushData({ company: current, ats: null, error: message });
            }
        }
    };

    const workers = Array.from({ length: Math.min(5, boards.length) }, () => worker());
    await Promise.all(workers);

    await Actor.exit();
}
}
