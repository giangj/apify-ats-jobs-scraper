import { describe, expect, it, vi } from 'vitest';
import type { AddressInfo } from 'node:net';
import { parseBoardTarget, scrapeAtsBoard } from '../src/atsScraper.js';
import { createExpressApp } from '../src/mcpServer.js';
import type { FetchResponse, SafeFetcher } from '../src/security.js';

function makeRes(url: string, body: string, status = 200): FetchResponse {
    return {
        url,
        status,
        ok: status >= 200 && status < 300,
        contentType: 'application/json',
        headers: {},
        body,
    };
}

describe('parseBoardTarget', () => {
    it('parses URLs and shorthands for Greenhouse, Lever, and Ashby', () => {
        expect(parseBoardTarget('https://boards.greenhouse.io/anthropic')).toMatchObject({ ats: 'greenhouse', slug: 'anthropic' });
        expect(parseBoardTarget('https://job-boards.greenhouse.io/stripe')).toMatchObject({ ats: 'greenhouse', slug: 'stripe' });
        expect(parseBoardTarget('greenhouse:figma')).toMatchObject({ ats: 'greenhouse', slug: 'figma' });
        expect(parseBoardTarget('https://jobs.lever.co/palantir')).toMatchObject({ ats: 'lever', slug: 'palantir' });
        expect(parseBoardTarget('lever:netlify')).toMatchObject({ ats: 'lever', slug: 'netlify' });
        expect(parseBoardTarget('https://jobs.ashbyhq.com/linear')).toMatchObject({ ats: 'ashby', slug: 'linear' });
        expect(parseBoardTarget('ashby:openai')).toMatchObject({ ats: 'ashby', slug: 'openai' });
        expect(parseBoardTarget('https://boards.eu.greenhouse.io/eurcorp')).toMatchObject({
            ats: 'greenhouse',
            slug: 'eurcorp',
            apiUrl: 'https://boards-api.eu.greenhouse.io/v1/boards/eurcorp/jobs?content=true',
        });
        expect(parseBoardTarget('https://jobs.eu.lever.co/berlinlabs')).toMatchObject({
            ats: 'lever',
            slug: 'berlinlabs',
            apiUrl: 'https://api.eu.lever.co/v0/postings/berlinlabs?mode=json',
        });
    });

    it('rejects unsupported hosts and path-injection slugs', () => {
        expect(() => parseBoardTarget('https://evil.example/anthropic')).toThrow(/Unsupported/);
        expect(() => parseBoardTarget('greenhouse:../admin')).toThrow(/Invalid/);
        expect(() => parseBoardTarget('ashby:foo?bar=1')).toThrow(/Invalid/);
    });
});

describe('scrapeAtsBoard normalization & filters', () => {
    it('normalizes Greenhouse jobs and extracts salary & remote flags', async () => {
        const gh = {
            jobs: [
                {
                    id: 1,
                    title: 'Senior ML Engineer',
                    absolute_url: 'https://boards.greenhouse.io/anthropic/jobs/1',
                    updated_at: '2026-12-20T10:00:00Z',
                    location: { name: 'Remote, US' },
                    departments: [{ name: 'Engineering' }],
                    content: '&lt;p&gt;Compensation: $220,000 - $300,000 base plus equity.&lt;/p&gt;',
                },
                {
                    id: 2,
                    title: 'Account Executive',
                    absolute_url: 'https://boards.greenhouse.io/anthropic/jobs/2',
                    updated_at: '2026-12-19T10:00:00Z',
                    location: { name: 'San Francisco, CA' },
                    departments: [{ name: 'Sales' }],
                    content: '<p>Enterprise sales role.</p>',
                },
            ],
        };
        const fetcher: SafeFetcher = async (url) => makeRes(url, JSON.stringify(gh));
        const res = await scrapeAtsBoard('greenhouse:anthropic', { remoteOnly: true, keyword: 'engineer' }, { fetcher });
        expect(res.summary.totalOpenRoles).toBe(2);
        expect(res.summary.remoteRoles).toBe(1);
        expect(res.jobs).toHaveLength(1);
        expect(res.jobs[0].isRemote).toBe(true);
        expect(res.jobs[0].salaryRange).toBe('$220,000 - $300,000');
    });

    it('extracts GBP/EUR salary ranges located past the 320-char summary truncation point', async () => {
        const longIntro = 'Build resilient distributed systems with our core engineering team. '.repeat(8);
        const gh = {
            jobs: [
                {
                    id: 99,
                    title: 'Backend Engineer',
                    location: { name: 'London, UK' },
                    content: `<p>${longIntro}</p><p>Pay band: £95,000 - £125,000 per year.</p>`,
                },
                {
                    id: 100,
                    title: 'Frontend Engineer',
                    location: { name: 'Berlin, DE' },
                    content: `<p>${longIntro}</p><p>Compensation: €75k - €95k.</p>`,
                },
            ],
        };
        const fetcher: SafeFetcher = async (url) => makeRes(url, JSON.stringify(gh));
        const res = await scrapeAtsBoard('https://boards.eu.greenhouse.io/eurcorp', {}, { fetcher });
        expect(res.jobs[0].salaryRange).toBe('£95,000 - £125,000');
        expect(res.jobs[0].descriptionSummary!.length).toBeLessThanOrEqual(320);
        expect(res.jobs[1].salaryRange).toBe('€75k - €95k');
    });

    it('normalizes Lever top-level array postings with salary range', async () => {
        const lever = [
            {
                id: 'lv-1',
                text: 'Product Designer',
                hostedUrl: 'https://jobs.lever.co/palantir/lv-1',
                createdAt: 1735000000000,
                workplaceType: 'remote',
                categories: { department: 'Design', location: 'London, UK', commitment: 'Full-time' },
                salaryRange: { min: 90000, max: 130000, currency: 'GBP', interval: 'per-year-salary' },
                descriptionPlain: 'Design mission-critical interfaces.',
            },
        ];
        const fetcher: SafeFetcher = async (url) => makeRes(url, JSON.stringify(lever));
        const res = await scrapeAtsBoard('https://jobs.lever.co/palantir', {}, { fetcher });
        expect(res.summary.ats).toBe('lever');
        expect(res.jobs[0].isRemote).toBe(true);
        expect(res.jobs[0].employmentType).toBe('Full-time');
        expect(res.jobs[0].salaryRange).toBe('GBP 90,000–130,000 / per-year-salary');
    });

    it('normalizes Ashby jobs with compensation summary and location filter', async () => {
        const ashby = {
            jobs: [
                {
                    id: 'a-1',
                    title: 'Staff Backend Engineer',
                    department: 'Engineering',
                    employmentType: 'FullTime',
                    location: 'Remote - Europe',
                    isRemote: true,
                    publishedAt: '2026-12-22T00:00:00Z',
                    applyUrl: 'https://jobs.ashbyhq.com/linear/a-1/application',
                    descriptionPlain: 'Build fast sync engines.',
                    compensation: { compensationTierSummary: '$190K - $240K' },
                },
            ],
        };
        const fetcher: SafeFetcher = async (url) => makeRes(url, JSON.stringify(ashby));
        const res = await scrapeAtsBoard('ashby:linear', { locationFilter: 'europe' }, { fetcher });
        expect(res.summary.ats).toBe('ashby');
        expect(res.jobs[0].salaryRange).toBe('$190K - $240K');
        expect(res.jobs[0].applyUrl).toContain('ashbyhq.com');
    });

    it('throws on HTTP error so billing never triggers', async () => {
        const fetcher: SafeFetcher = async (url) => makeRes(url, 'Not Found', 404);
        await expect(scrapeAtsBoard('greenhouse:missing', {}, { fetcher })).rejects.toThrow(/HTTP 404/);
    });
});

describe('MCP Express server', () => {
    it('serves readiness probe, lists tools, and never charges on error', async () => {
        const chargeFn = vi.fn(async () => undefined);
        const failFetcher: SafeFetcher = async (url) => makeRes(url, 'Not Found', 404);
        const app = createExpressApp({ fetcher: failFetcher, chargeFn });
        const server = app.listen(0);
        try {
            const { port } = server.address() as AddressInfo;
            const probe = await fetch(`http://127.0.0.1:${port}/`, {
                headers: { 'x-apify-container-server-readiness-probe': '1' },
            });
            expect(probe.status).toBe(200);
            expect(await probe.text()).toBe('ok\n');

            const listRes = await fetch(`http://127.0.0.1:${port}/mcp`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
                body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
            });
            const listText = await listRes.text();
            expect(listText).toContain('scrape_ats_board');
            expect(listText).toContain('search_company_jobs');
            expect(listText).toContain('batch_scan_ats_boards');

            const callRes = await fetch(`http://127.0.0.1:${port}/mcp`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
                body: JSON.stringify({
                    jsonrpc: '2.0',
                    id: 2,
                    method: 'tools/call',
                    params: { name: 'scrape_ats_board', arguments: { board: 'greenhouse:none' } },
                }),
            });
            expect(await callRes.text()).toContain('not charged');
            expect(chargeFn).not.toHaveBeenCalled();
        } finally {
            server.close();
        }
    });
});
