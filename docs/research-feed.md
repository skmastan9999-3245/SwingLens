# Authorized quarterly fundamentals and corporate-action feed (V9)
This is a normalized interface for a provider or an owner-managed adapter that you are authorized to use. No exchange scraping, assumed provider, paid-data bypass, or live credentials are included. **The actual live source still requires a licensed/authorized endpoint and access.** The optional bearer token is stored under the current Windows user's DPAPI and never returned to the web UI.

After installing V9, use Windows Start → **SwingLens V9 - Research feed**. Enter a descriptive provider label, its exact HTTPS endpoint, and its optional bearer token. The endpoint must use HTTPS on port 443, with no credentials, query string, or fragment. The local `StateV9/research-feed.json` configuration contains the endpoint and label only; `research-feed.dpapi` contains an encrypted endpoint-bound token, if supplied. Remove both files to disable the source; the historical research cache is retained separately, but not exposed without the matching configuration. Do not place credentials in provider names, URLs or data records. The feed may use a back-end adapter owned/authorized by you; its schema is below.

The runner fetches automatically at startup, on source change, and every six hours, with a five-minute minimum manual refresh interval and a 15-minute cooldown after failures. Fundamentals → **Authorized runner feed** shows accepted snapshot counts, last retrieval, data age and per-company releases available strictly before an as-of date. **Sync research feed** schedules a bounded refresh; manual verified JSON import remains available independently. No unverified default data is shown.

## Required normalized JSON schema
The response must be HTTP 200 with `Content-Type: application/json` (optional charset); redirects and responses over 16 MiB are rejected. Provide `schemaVersion: 1`, matching provider label, `filings` and `corporateActions` arrays. Initial responses should contain relevant historical revisions, followed by incremental publications. Example **fictional** records:

```json
{
  "schemaVersion": 1,
  "provider": "My authorized data adapter",
  "filings": [
    {"symbol":"NSE:TEST-EQ","periodEnd":"2025-09-30","publishedAt":"2025-11-01","source":"Issuer filing reference Q2","currency":"INR","units":"crore","revenue":100,"netProfit":20},
    {"symbol":"NSE:TEST-EQ","periodEnd":"2025-09-30","publishedAt":"2025-12-01","source":"Issuer published revision","currency":"INR","units":"crore","revenue":105,"netProfit":21}
  ],
  "corporateActions": [
    {"symbol":"NSE:TEST-EQ","type":"SPLIT","effectiveDate":"2025-12-02","publishedAt":"2025-10-01","source":"Issuer action reference","newSharesPerOldShare":2}
  ]
}
```

Symbols must be exact NSE equity symbols. All dates are ISO dates, publication must not be in the future, and source must be a record-level filing/action reference. Optional numeric filing fields: `revenue`, `netProfit`, `salesGrowth`, `profitGrowth`, `earningsAcceleration`, `roce`, `debtEquity`, `cashFlowToProfit`, `marginChange`, `promoterHoldingChange`, `institutionalHoldingChange`. Growth, ROCE and margin change are percentages; ratios are decimals; currency and units must be comparable. Keep same-day publication versions consistent; conflicting revisions with identical symbol, period/date and publication date are rejected, and later publication dates preserve history. On query, same-day publication is conservatively excluded rather than assuming it was known at the session open.

Actions: only `SPLIT` or `BONUS` accepted; `newSharesPerOldShare` is post-action shares divided by pre-action shares (e.g. 2-for-1 split or 1-for-1 bonus = 2). Upcoming effective dates are displayed only after the action has been published. **No automatic historical adjustment** is made: the provider's raw/adjusted FYERS candle basis is not proven. The corporate-action adjustment utility requires an explicit verified raw basis and caller-supplied actions. Applying an action to already-adjusted candles would double-adjust them; do not enable this without a trustworthy price adjustment contract and point-in-time backtest validation. Dividends, rights and M&A are outside this normalized split/bonus contract.

The normalized snapshot cache is capped (50,000 filings and 20,000 action versions, 16 MiB total), stored atomically as a separate `research-cache.json`, and never modifies the FYERS SQLite history. Malformed/oversized/conflicting updates do not replace the previously accepted cache. A source change cannot expose the prior source's cache. One symbol/date query returns a bounded 2,000 filings plus known action versions. If an existing cache has an erroneous original publication, the data owner must deliberately correct the source/cache; the runner does not silently rewrite history.

CI uses fictional fixture records, no paid feed credentials. A real provider connection, source rights, population/coverage, and platform's first trusted signed installation remain separate live acceptance checks.
