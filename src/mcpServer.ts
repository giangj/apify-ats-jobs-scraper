import cors from 'cors';
import express, { type Express, type Request, type Response } from 'express';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { scrapeAtsBoard } from './atsScraper.js';
import { chargeEventSafe, type ChargeFn } from './billing.js';
import { safeFetchText, type SafeFetcher } from './security.js';

export interface McpServerDeps {
    fetcher?: SafeFetcher;
    chargeFn?: ChargeFn;
}

export const TOOL_NAMES = [
    'scrape_ats_board',
    'search_company_jobs',
    'batch_scan_ats_boards',
] as const;

function jsonResult(payload: Record<string, unknown>): CallToolResult {
    return {
        content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
        structuredContent: payload,
    };
}

function errorResult(message: string): CallToolResult {
    return {
        isError: true,
        content: [{ type: 'text', text: `Error (not charged): ${message}` }],
    };
}

export function createMcpServer(deps: McpServerDeps = {}): McpServer {
    const fetcher = deps.fetcher ?? safeFetchText;
    const chargeFn = deps.chargeFn ?? chargeEventSafe;

    const server = new McpServer(
        { name: 'ats-jobs-scraper-mcp', version: '1.0.0' },
        { capabilities: { logging: {} } },
    );

    server.registerTool(
        'scrape_ats_board',
        {
            description:
                'Fetches normalized open jobs, departments, remote flags, salary ranges & apply links from a public Greenhouse, Lever, or Ashby board. Never charged on error.',
            inputSchema: {
                board: z.string().min(3).describe('Board URL or shorthand (e.g. "greenhouse:anthropic", "ashby:linear", "lever:palantir")'),
                maxJobs: z.number().int().min(1).max(200).optional().default(20),
                keyword: z.string().optional().default(''),
                locationFilter: z.string().optional().default(''),
                remoteOnly: z.boolean().optional().default(false),
            },
        },
        async ({ board, maxJobs, keyword, locationFilter, remoteOnly }) => {
            try {
                const res = await scrapeAtsBoard(
                    board,
                    { maxJobsPerBoard: maxJobs, keyword, locationFilter, remoteOnly },
                    { fetcher },
                );
                await chargeFn('board-scanned', 1);
                if (res.jobs.length > 0) await chargeFn('job-extracted', res.jobs.length);
                return jsonResult(res as unknown as Record<string, unknown>);
            } catch (error) {
                return errorResult(error instanceof Error ? error.message : String(error));
            }
        },
    );

    server.registerTool(
        'search_company_jobs',
        {
            description:
                'Searches a single ATS board for specific roles (keyword, location, remoteOnly) and returns hiring summary + matched jobs. Never charged on error.',
            inputSchema: {
                board: z.string().min(3),
                keyword: z.string().min(1),
                remoteOnly: z.boolean().optional().default(false),
                maxJobs: z.number().int().min(1).max(100).optional().default(15),
            },
        },
        async ({ board, keyword, remoteOnly, maxJobs }) => {
            try {
                const res = await scrapeAtsBoard(
                    board,
                    { maxJobsPerBoard: maxJobs, keyword, remoteOnly },
                    { fetcher },
                );
                await chargeFn('board-scanned', 1);
                if (res.jobs.length > 0) await chargeFn('job-extracted', res.jobs.length);
                return jsonResult(res as unknown as Record<string, unknown>);
            } catch (error) {
                return errorResult(error instanceof Error ? error.message : String(error));
            }
        },
    );

    server.registerTool(
        'batch_scan_ats_boards',
        {
            description:
                'Scans 2-15 company ATS boards in parallel to return open headcount & hiring signal summaries (departments, remote count). Charged only for boards that succeed.',
            inputSchema: {
                boards: z.array(z.string().min(3)).min(2).max(15),
            },
        },
        async ({ boards }) => {
            const unique = Array.from(new Set(boards.map((b) => b.trim()).filter(Boolean))).slice(0, 15);
            const results = await Promise.all(
                unique.map(async (board) => {
                    try {
                        const res = await scrapeAtsBoard(board, { maxJobsPerBoard: 1 }, { fetcher });
                        await chargeFn('board-scanned', 1);
                        return { ...res.summary, error: null };
                    } catch (error) {
                        return {
                            company: board,
                            error: error instanceof Error ? error.message : String(error),
                        };
                    }
                }),
            );
            return jsonResult({
                totalBoards: results.length,
                successfulBoards: results.filter((r) => r.error === null).length,
                boards: results,
            });
        },
    );

    return server;
}

export function createExpressApp(deps: McpServerDeps = {}): Express {
    const app = express();
    app.use(express.json({ limit: '1mb' }));
    app.use(cors({ origin: '*', exposedHeaders: ['Mcp-Session-Id'] }));

    app.get('/', (req: Request, res: Response) => {
        if (req.headers['x-apify-container-server-readiness-probe']) {
            res.status(200).send('ok\n');
            return;
        }
        res.status(200).json({
            name: 'ats-jobs-scraper-mcp',
            version: '1.0.0',
            status: 'ok',
            mcpPath: '/mcp',
            tools: TOOL_NAMES,
        });
    });

    app.post('/mcp', async (req: Request, res: Response) => {
        const server = createMcpServer(deps);
        try {
            const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
            await server.connect(transport);
            await transport.handleRequest(req, res, req.body);
            res.on('close', () => {
                transport.close().catch(() => undefined);
                server.close().catch(() => undefined);
            });
        } catch (error) {
            if (!res.headersSent) {
                res.status(500).json({
                    jsonrpc: '2.0',
                    error: {
                        code: -32603,
                        message: error instanceof Error ? error.message : 'Internal server error',
                    },
                    id: null,
                });
            }
        }
    });

    app.get('/mcp', (_req: Request, res: Response) => {
        res.status(405).json({ jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed. Use POST /mcp.' }, id: null });
    });

    app.delete('/mcp', (_req: Request, res: Response) => {
        res.status(405).json({
            jsonrpc: '2.0',
            error: { code: -32000, message: 'Method not allowed. Stateless transport does not support session DELETE.' },
            id: null,
        });
    });

    return app;
}
