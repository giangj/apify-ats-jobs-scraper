import * as cheerio from 'cheerio';
import { safeFetchText, type SafeFetcher } from './security.js';

export type AtsPlatform = 'greenhouse' | 'lever' | 'ashby';

export interface BoardTarget {
    ats: AtsPlatform;
    slug: string;
    apiUrl: string;
}

export interface NormalizedJob {
    company: string;
    ats: AtsPlatform;
    jobId: string;
    title: string;
    department: string | null;
    location: string | null;
    isRemote: boolean;
    employmentType: string | null;
    salaryRange: string | null;
    postedAt: string | null;
    applyUrl: string | null;
    descriptionSummary: string | null;
    error: null;
}

export interface AtsBoardSummary {
    company: string;
    ats: AtsPlatform;
    totalOpenRoles: number;
    matchedRoles: number;
    remoteRoles: number;
    departments: string[];
}

export interface AtsBoardResult {
    summary: AtsBoardSummary;
    jobs: NormalizedJob[];
}

export interface ScrapeBoardOptions {
    maxJobsPerBoard?: number;
    keyword?: string;
    locationFilter?: string;
    remoteOnly?: boolean;
}

export interface ScrapeBoardDeps {
    fetcher?: SafeFetcher;
}

const SLUG_REGEX = /^[a-zA-Z0-9._-]{1,80}$/;

function assertValidSlug(rawSlug: string, ats: AtsPlatform): string {
    const slug = rawSlug.trim();
    if (!SLUG_REGEX.test(slug) || slug.includes('..')) {
        throw new Error(`Invalid ${ats} board slug: "${rawSlug}"`);
    }
    return slug;
}

function buildApiUrl(ats: AtsPlatform, slug: string, eu = false): string {
    if (ats === 'greenhouse') {
        const host = eu ? 'boards-api.eu.greenhouse.io' : 'boards-api.greenhouse.io';
        return `https://${host}/v1/boards/${slug}/jobs?content=true`;
    }
    if (ats === 'lever') {
        const host = eu ? 'api.eu.lever.co' : 'api.lever.co';
        return `https://${host}/v0/postings/${slug}?mode=json`;
    }
    return `https://api.ashbyhq.com/posting-api/job-board/${slug}`;
}

/**
 * Parses public Greenhouse, Lever, or Ashby board URLs or shorthand (e.g. "greenhouse:anthropic").
 * Strictly validates slug to prevent path injection or SSRF.
 */
export function parseBoardTarget(raw: string): BoardTarget {
    const trimmed = raw.trim();
    if (!trimmed) throw new Error('Board URL or shorthand cannot be empty.');

    const shortMatch = trimmed.match(/^(greenhouse|lever|ashby):(.+)$/i);
    if (shortMatch) {
        const ats = shortMatch[1].toLowerCase() as AtsPlatform;
        const slug = assertValidSlug(shortMatch[2], ats);
        return { ats, slug, apiUrl: buildApiUrl(ats, slug) };
    }

    let parsed: URL;
    try {
        parsed = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
    } catch {
        throw new Error(`Invalid ATS board URL or shorthand: "${raw}"`);
    }

    const host = parsed.hostname.toLowerCase();
    const firstSegment = parsed.pathname.split('/').filter(Boolean)[0] ?? '';

    if (host === 'boards.greenhouse.io' || host === 'job-boards.greenhouse.io') {
        const slug = assertValidSlug(firstSegment, 'greenhouse');
        return { ats: 'greenhouse', slug, apiUrl: buildApiUrl('greenhouse', slug, false) };
    }
    if (host === 'boards.eu.greenhouse.io' || host === 'job-boards.eu.greenhouse.io') {
        const slug = assertValidSlug(firstSegment, 'greenhouse');
        return { ats: 'greenhouse', slug, apiUrl: buildApiUrl('greenhouse', slug, true) };
    }
    if (host === 'jobs.lever.co') {
        const slug = assertValidSlug(firstSegment, 'lever');
        return { ats: 'lever', slug, apiUrl: buildApiUrl('lever', slug, false) };
    }
    if (host === 'jobs.eu.lever.co') {
        const slug = assertValidSlug(firstSegment, 'lever');
        return { ats: 'lever', slug, apiUrl: buildApiUrl('lever', slug, true) };
    }
    if (host === 'jobs.ashbyhq.com') {
        const slug = assertValidSlug(firstSegment, 'ashby');
        return { ats: 'ashby', slug, apiUrl: buildApiUrl('ashby', slug) };
    }

    throw new Error(
        `Unsupported ATS host "${host}". Supported: boards.greenhouse.io, boards.eu.greenhouse.io, job-boards.greenhouse.io, job-boards.eu.greenhouse.io, jobs.lever.co, jobs.eu.lever.co, jobs.ashbyhq.com, or prefix greenhouse:/lever:/ashby:.`,
    );
}

function stripHtmlFullText(rawHtml: string | undefined | null): string | null {
    if (!rawHtml) return null;
    const decoded = rawHtml.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/&quot;/g, '"');
    const text = cheerio.load(decoded).text().replace(/\s+/g, ' ').trim();
    return text || null;
}

function truncateSummary(text: string | null, maxChars = 320): string | null {
    if (!text) return null;
    return text.length > maxChars ? `${text.slice(0, maxChars - 1)}…` : text;
}

function extractSalaryFromText(text: string | null): string | null {
    if (!text) return null;
    const m = text.match(/([$€£]\s?[0-9]{2,3}(?:,[0-9]{3})*(?:k)?\s*[-–—to]+\s*[$€£]\s?[0-9]{2,3}(?:,[0-9]{3})*(?:k)?)/i);
    return m ? m[1].replace(/\s+/g, ' ').trim() : null;
}

function detectRemote(location: string | null, workplaceType: string | null, title: string): boolean {
    const hay = `${location ?? ''} ${workplaceType ?? ''} ${title}`.toLowerCase();
    return /\bremote\b|\bdistributed\b|\bwork from home\b|\banywhere\b/.test(hay);
}

interface GreenhouseJob {
    id?: number | string;
    title?: string;
    absolute_url?: string;
    updated_at?: string;
    location?: { name?: string };
    departments?: Array<{ name?: string }>;
    content?: string;
}

interface LeverPosting {
    id?: string;
    text?: string;
    hostedUrl?: string;
    applyUrl?: string;
    createdAt?: number;
    workplaceType?: string;
    categories?: {
        department?: string;
        team?: string;
        location?: string;
        commitment?: string;
    };
    salaryRange?: {
        min?: number;
        max?: number;
        currency?: string;
        interval?: string;
    };
    descriptionPlain?: string;
}

interface AshbyJob {
    id?: string;
    title?: string;
    department?: string;
    team?: string;
    employmentType?: string;
    location?: string;
    isRemote?: boolean;
    publishedAt?: string;
    jobUrl?: string;
    applyUrl?: string;
    descriptionPlain?: string;
    descriptionHtml?: string;
    compensation?: {
        compensationTierSummary?: string;
    };
}

function formatLeverSalary(range: LeverPosting['salaryRange']): string | null {
    if (!range || (range.min === undefined && range.max === undefined)) return null;
    const curr = range.currency ?? 'USD';
    const min = range.min !== undefined ? range.min.toLocaleString('en-US') : '?';
    const max = range.max !== undefined ? range.max.toLocaleString('en-US') : '?';
    const interval = range.interval ? ` / ${range.interval}` : '';
    return `${curr} ${min}–${max}${interval}`;
}

export async function scrapeAtsBoard(
    rawBoard: string,
    options: ScrapeBoardOptions = {},
    deps: ScrapeBoardDeps = {},
): Promise<AtsBoardResult> {
    const fetcher = deps.fetcher ?? safeFetchText;
    const target = parseBoardTarget(rawBoard);
    const maxJobs = Math.min(500, Math.max(1, options.maxJobsPerBoard ?? 20));
    const keyword = (options.keyword ?? '').trim().toLowerCase();
    const locFilter = (options.locationFilter ?? '').trim().toLowerCase();
    const remoteOnly = Boolean(options.remoteOnly);

    const res = await fetcher(target.apiUrl);
    if (!res.ok) {
        throw new Error(`ATS API returned HTTP ${res.status} for ${target.ats}:${target.slug}`);
    }

    let rawJobs: NormalizedJob[] = [];
    const parsed = JSON.parse(res.body) as unknown;

    if (target.ats === 'greenhouse') {
        const list = (parsed as { jobs?: GreenhouseJob[] }).jobs;
        if (!Array.isArray(list)) throw new Error(`Invalid Greenhouse payload for ${target.slug}`);
        rawJobs = list.map((j) => {
            const title = (j.title ?? '').trim();
            const location = j.location?.name?.trim() || null;
            const fullText = stripHtmlFullText(j.content);
            const summary = truncateSummary(fullText);
            return {
                company: target.slug,
                ats: 'greenhouse',
                jobId: String(j.id ?? ''),
                title,
                department: j.departments?.[0]?.name?.trim() || null,
                location,
                isRemote: detectRemote(location, null, title),
                employmentType: null,
                salaryRange: extractSalaryFromText(fullText),
                postedAt: j.updated_at || null,
                applyUrl: j.absolute_url || null,
                descriptionSummary: summary,
                error: null,
            };
        });
    } else if (target.ats === 'lever') {
        if (!Array.isArray(parsed)) throw new Error(`Invalid Lever payload for ${target.slug}`);
        rawJobs = (parsed as LeverPosting[]).map((j) => {
            const title = (j.text ?? '').trim();
            const location = j.categories?.location?.trim() || null;
            const fullText = j.descriptionPlain ? j.descriptionPlain.replace(/\s+/g, ' ').trim() : null;
            const summary = truncateSummary(fullText);
            return {
                company: target.slug,
                ats: 'lever',
                jobId: String(j.id ?? ''),
                title,
                department: j.categories?.department?.trim() || j.categories?.team?.trim() || null,
                location,
                isRemote: detectRemote(location, j.workplaceType ?? null, title),
                employmentType: j.categories?.commitment?.trim() || null,
                salaryRange: formatLeverSalary(j.salaryRange) ?? extractSalaryFromText(fullText),
                postedAt: typeof j.createdAt === 'number' ? new Date(j.createdAt).toISOString() : null,
                applyUrl: j.applyUrl || j.hostedUrl || null,
                descriptionSummary: summary,
                error: null,
            };
        });
    } else {
        const list = (parsed as { jobs?: AshbyJob[] }).jobs;
        if (!Array.isArray(list)) throw new Error(`Invalid Ashby payload for ${target.slug}`);
        rawJobs = list.map((j) => {
            const title = (j.title ?? '').trim();
            const location = j.location?.trim() || null;
            const fullText = j.descriptionPlain
                ? j.descriptionPlain.replace(/\s+/g, ' ').trim()
                : stripHtmlFullText(j.descriptionHtml);
            const summary = truncateSummary(fullText);
            return {
                company: target.slug,
                ats: 'ashby',
                jobId: String(j.id ?? ''),
                title,
                department: j.department?.trim() || j.team?.trim() || null,
                location,
                isRemote: Boolean(j.isRemote) || detectRemote(location, null, title),
                employmentType: j.employmentType?.trim() || null,
                salaryRange: j.compensation?.compensationTierSummary?.trim() || extractSalaryFromText(fullText),
                postedAt: j.publishedAt || null,
                applyUrl: j.applyUrl || j.jobUrl || null,
                descriptionSummary: summary,
                error: null,
            };
        });
    }

    const validJobs = rawJobs.filter((j) => Boolean(j.title));
    const filtered = validJobs
        .filter((j) => (remoteOnly ? j.isRemote : true))
        .filter((j) => (!locFilter ? true : (j.location ?? '').toLowerCase().includes(locFilter)))
        .filter((j) => {
            if (!keyword) return true;
            const hay = `${j.title} ${j.department ?? ''} ${j.descriptionSummary ?? ''}`.toLowerCase();
            return hay.includes(keyword);
        })
        .slice(0, maxJobs);

    const departments = Array.from(
        new Set(validJobs.map((j) => j.department).filter((d): d is string => Boolean(d))),
    ).sort();

    return {
        summary: {
            company: target.slug,
            ats: target.ats,
            totalOpenRoles: validJobs.length,
            matchedRoles: filtered.length,
            remoteRoles: validJobs.filter((j) => j.isRemote).length,
            departments: departments.slice(0, 20),
        },
        jobs: filtered,
    };
}
