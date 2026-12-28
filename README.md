# Greenhouse, Lever & Ashby ATS Job Board Scraper (MCP + Batch)

Fast **API-first** job board scraper and **Model Context Protocol (MCP)** Server for **Greenhouse**, **Lever**, and **Ashby** public ATS feeds. Extract structured roles, departments, remote status, salary ranges, posted dates, and apply links—ideal for recruiting intelligence, B2B hiring-signal lead gen, and AI career agents.

## Why Use This Actor?

- **Zero-Charge-on-Error Guarantee**: No `actor-start` fee. Billing fires *only* after valid board data is returned.
- **3 Major ATS Platforms in 1 Unified Schema**: Supports `boards.greenhouse.io`, `job-boards.greenhouse.io`, `jobs.lever.co`, and `jobs.ashbyhq.com` (or shorthands like `greenhouse:anthropic`, `ashby:linear`, `lever:palantir`).
- **Smart Filtering**: Filter by `keyword`, `locationFilter`, `remoteOnly`, and `maxJobsPerBoard`.
- **Dual Mode (Batch + Standby MCP Server)**: Run batch scans up to 30 boards in parallel or attach live over `/mcp`.

## Pricing (Pay-Per-Event)

| Event / Tool | Price (USD) | Per 1,000 | Description |
| :--- | :---: | :---: | :--- |
| `job-extracted` (Primary) | `$0.002` | `$2.00` | Per normalized job listing (title, department, location, remote, salary, apply URL). |
| `board-scanned` | `$0.005` | `$5.00` | Per ATS board successfully scanned (total open roles, remote count, departments). |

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

## Connect via MCP (Claude Desktop, Cursor, n8n, Make)

```json
{
  "mcpServers": {
    "ats-jobs-scraper": {
      "url": "https://<your-actor-standby-url>/mcp"
    }
  }
}
```

### Exposed MCP Tools
1. `scrape_ats_board` — Normalized open jobs + summary for 1 ATS board.
2. `search_company_jobs` — Keyword/remote filtered role search on 1 board.
3. `batch_scan_ats_boards` — Fast parallel hiring-signal summary across 2–15 companies (`$0.005`/board).

## Compliance & Security

Only queries official public ATS JSON feeds. Validates board slugs strictly to prevent path injection and blocks private/metadata hosts via built-in SSRF checks.

## Related Tools

- [AI Website Intelligence & `llms.txt` Auditor (MCP)](https://apify.com/maroon_jumpstart/apify-mcp-site-intel?fpr=x69q1l)
- [B2B Contact Scraper & MX/SPF/DMARC Enricher (MCP)](https://apify.com/maroon_jumpstart/apify-b2b-contact-enricher?fpr=x69q1l)
- [Shopify & WooCommerce Product & Pricing Scraper (MCP)](https://apify.com/maroon_jumpstart/apify-shopify-woo-scraper?fpr=x69q1l)
- [Free AI API Cost & Automation ROI Calculator](https://giangj.github.io/ai-stack-calc-web/)
- Strategy Lab: [giangj/revenue-engine-lab](https://github.com/giangj/revenue-engine-lab)

## License

[MIT](./LICENSE) © 2026 `giangj`
