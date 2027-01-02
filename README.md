# Greenhouse, Lever & Ashby ATS Job Board Scraper (MCP + Batch)

[![Indexed on TensorBlock MCP Index](https://mcp-index.tensorblock.co/v1/servers/github-giangj-apify-ats-jobs-scraper-79d8d34c/badge.svg)](https://tensorblock.co/mcp/servers/github-giangj-apify-ats-jobs-scraper-79d8d34c)
[![Listed on mcpservers.org](https://mcpservers.org/badge.svg)](https://mcpservers.org/servers/giangj/apify-ats-jobs-scraper)
[![giangj/apify-ats-jobs-scraper MCP server](https://glama.ai/mcp/servers/giangj/apify-ats-jobs-scraper/badges/score.svg)](https://glama.ai/mcp/servers/giangj/apify-ats-jobs-scraper)

Fast **API-first** job board scraper and **Model Context Protocol (MCP)** Server for **Greenhouse**, **Lever**, and **Ashby** public ATS feeds. Extract normalized roles, departments, remote status, salary ranges, posted dates, and apply links—built for recruiting intelligence, B2B hiring-signal lead generation, and AI career agents.

- **Pay-Per-Event (Zero-Charge-on-Error):** `$0.002` per extracted job (**`$2 / 1,000 jobs`**) and `$0.005` per scanned board. No `actor-start` fee.
- **3 ATS Platforms, 1 Unified Schema:** Supports `boards.greenhouse.io`, `job-boards.greenhouse.io`, `jobs.lever.co`, and `jobs.ashbyhq.com` (plus shorthands like `greenhouse:anthropic`, `ashby:linear`, `lever:palantir`).
- **Standby MCP Server (`/mcp`):** Plug directly into **Claude Desktop**, **Cursor**, **n8n**, or **Make.com**.

---

## Top Use Cases

- **B2B Buying Signals & Intent Data:** Detect companies actively hiring engineers, SDRs, or security leads—strong triggers for outreach and agency prospecting.
- **Recruiting & Talent Market Intelligence:** Monitor open headcount, department growth, remote eligibility, and disclosed salary ranges across target competitors.
- **Job Aggregator & AI Career Agents:** Feed clean, deduplicated public job listings into job boards, Slack alerts, or MCP-powered candidate assistants.

---

## Pricing & Cost Comparison (Pay-Per-Event)

| Option | Price per 1,000 Jobs | Proxy / Browser Overhead | Charge on Dead Boards |
| :--- | :---: | :---: | :---: |
| **This Actor (`job-extracted`)** | **$2.00** (`$0.002`/job) | **$0** (Official public JSON) | **No ($0)** |
| **Hiring Summary (`board-scanned`)** | **$0.005 / board** | **$0** (Official public JSON) | **No ($0)** |
| Headless Browser Job Scraper | $12 – $40+ | High (Playwright + proxies) | Usually yes |
| Recruiting Data SaaS | $99 – $499 / mo | Seat lock-in | Fixed monthly fee |

Model your monthly volume savings at [Scraping & MCP Cost Benchmark](https://giangj.github.io/ai-stack-calc-web/?tab=scraping&wl=jobs&rec=25000).

---

## Batch Actor Input Example

```json
{
  "boards": [
    "https://jobs.ashbyhq.com/linear",
    "https://boards.greenhouse.io/anthropic"
  ],
  "maxJobsPerBoard": 20,
  "keyword": "",
  "locationFilter": "",
  "remoteOnly": false
}
```

## Sample Output (Dataset Item)

```json
{
  "company": "linear",
  "ats": "ashby",
  "title": "Senior Product Engineer",
  "department": "Engineering",
  "location": "Remote (Europe / US)",
  "isRemote": true,
  "employmentType": "Full-time",
  "salaryRange": "$180,000 - $220,000 USD",
  "postedAt": "2026-12-20T00:00:00.000Z",
  "applyUrl": "https://jobs.ashbyhq.com/linear/example-role",
  "error": null
}
```

---

## Quick Start Integrations

### cURL (Synchronous Apify API)

```bash
curl -X POST "https://api.apify.com/v2/acts/maroon_jumpstart~apify-ats-jobs-scraper/run-sync-get-dataset-items?token=$APIFY_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "boards": ["ashby:linear", "greenhouse:anthropic"],
    "maxJobsPerBoard": 20,
    "remoteOnly": true
  }'
```

### Node.js (`apify-client`)

```javascript
import { ApifyClient } from 'apify-client';

const client = new ApifyClient({ token: process.env.APIFY_TOKEN });
const run = await client.actor('maroon_jumpstart/apify-ats-jobs-scraper').call({
    boards: ['https://jobs.ashbyhq.com/linear', 'https://boards.greenhouse.io/anthropic'],
    maxJobsPerBoard: 20,
    remoteOnly: false,
});

const { items } = await client.dataset(run.defaultDatasetId).listItems();
console.log(items);
```

### Python (`apify-client`)

```python
import os
from apify_client import ApifyClient

client = ApifyClient(os.environ["APIFY_TOKEN"])
run = client.actor("maroon_jumpstart/apify-ats-jobs-scraper").call(run_input={
    "boards": ["ashby:linear", "greenhouse:anthropic"],
    "maxJobsPerBoard": 20,
    "keyword": "engineer",
})

for item in client.dataset(run["defaultDatasetId"]).iterate_items():
    print(item["company"], item["title"], item["isRemote"], item["applyUrl"])
```

### MCP Server (Claude Desktop, Cursor, n8n, Make)

```json
{
  "mcpServers": {
    "ats-jobs-scraper": {
      "url": "https://<your-actor-standby-url>/mcp"
    }
  }
}
```

**Exposed MCP Tools:**
1. `scrape_ats_board` — Normalized open jobs + summary for 1 ATS board.
2. `search_company_jobs` — Keyword/remote filtered role search on 1 board.
3. `batch_scan_ats_boards` — Fast parallel hiring-signal summary across 2–15 companies (`$0.005`/board).

---

## FAQ

### Which ATS platforms and URL formats are supported?
Greenhouse (`boards.greenhouse.io`, `job-boards.greenhouse.io`), Lever (`jobs.lever.co`), and Ashby (`jobs.ashbyhq.com`), plus shorthand slugs like `greenhouse:anthropic`, `lever:palantir`, and `ashby:linear`.

### How much does it cost to scan 100 company job boards?
At `$0.005` per board summary (`board-scanned`), scanning 100 boards costs **`$0.50`**. Extracting 1,000 normalized job listings costs **`$2.00`**.

### Can I filter by keyword, location, or remote-only roles?
Yes. Use `keyword` (title/department/summary), `locationFilter` (e.g. `San Francisco`, `London`, `Europe`), and `remoteOnly: true`.

### Will I be billed if a board slug does not exist or returns 404?
No. Billing fires only after valid public board data is returned.

---

## Full HTTP + MCP Actor Suite

| Actor | Best For | Starting Price |
| :--- | :--- | :---: |
| **[B2B Contact Scraper & MX/SPF/DMARC Enricher (MCP)](https://apify.com/maroon_jumpstart/apify-b2b-contact-enricher?fpr=x69q1l)** | Emails, phones, socials, 30+ tech/ad pixels & live DNS checks | `$8 / 1,000` |
| **[AI Website Intelligence & `llms.txt` Auditor (MCP)](https://apify.com/maroon_jumpstart/apify-mcp-site-intel?fpr=x69q1l)** | AI-readiness score (`0–100`), `robots.txt` AI crawlers & clean RAG Markdown | `$5 / 1,000` |
| **[Shopify & WooCommerce Product & Pricing Scraper (MCP)](https://apify.com/maroon_jumpstart/apify-shopify-woo-scraper?fpr=x69q1l)** | Prices, discounts, SKU, variants & stock status | `$1 / 1,000` |
| **[Bulk URL Status, SSL/TLS & Broken Link Checker (MCP)](https://apify.com/maroon_jumpstart/apify-ssl-broken-link-auditor?fpr=x69q1l)** | Status codes, redirects, TTFB, TLS expiry & broken links | `$3 / 1,000` |

- Free FinOps Tool: [AI API Cost & Automation ROI Calculator](https://giangj.github.io/ai-stack-calc-web/)
- Strategy Lab: [giangj/revenue-engine-lab](https://github.com/giangj/revenue-engine-lab)

## Compliance & Security

Only queries official public ATS JSON feeds. Validates board slugs strictly to prevent path injection and blocks private/metadata hosts via built-in SSRF checks.

## Try it on Glama

View this server's listing on [Glama](https://glama.ai/mcp/servers/giangj/apify-ats-jobs-scraper) to:

- browse the server's tools and check its quality score
- test the server online using [MCP Inspector](https://glama.ai/mcp/inspector)

## License

[MIT](./LICENSE) © 2026 `giangj`
