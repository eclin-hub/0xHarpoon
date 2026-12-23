# Video Lens staged research intake

Opt-in, offline CLI for **untrusted research hypotheses**, not trading. The adapter does not read accounts, fetch videos, call AI, execute claims, or invoke the paper engine. No workflow or automatic strategy admission is wired to it. No UI added.

```sh
node scripts/video_ideas.mjs --input=/absolute/review/harpoon-ideas.jsonl
node scripts/video_ideas.mjs --input=/absolute/review/harpoon-ideas.jsonl --output=/absolute/review/video_ideas_review.json
```

Use a dedicated research directory **outside** any `paper` directory or Git metadata. By default JSON goes to stdout; explicit output must be a new file named `video_ideas_review.json`, with an existing parent directory. Existing files are never overwritten. The CLI will not create or alter any paper or ledger file. For a refreshed export, specify a new review directory.

## Contract

Video Lens JSONL records have schema `video_lens.idea.v1`: creator, stable source post ID, public source URL or null, source publication date (day/instant/unknown) and verification flag, acquisition instant or null, timecode, evidence kind and note, claim ID, scope/key/value, relation and related claim IDs, gaps, provisional state and promotion flag. No extra fields accepted. Values are inert bounded JSON; dangerous structural properties and unsupported URLs are rejected. Only common public video-platform HTTPS hostnames are allowed; this is a syntactic check, **not verification that a URL or its contents are public or true**. Unsupported URLs require manual review; the adapter never follows them.

The exporter record ID is a Python-canonical SHA256. Its format and conflicts are validated, but its original digest is not recomputed across Python/JavaScript float/string serialization. The consumer generates independent canonical SHA256 identities and full payload digests, rejects conflicting IDs/aliases and counts exact duplicates. Conflicting records are quarantined; no silent overwrite. Review JSON reports rejected line numbers/reasons without copying rejected payloads.

Dates are validated and preserved, including calendar-day precision. Future dates and acquisition before publication are refused. Day-only, unknown, unverified or acquisition-missing dates lack sufficiently precise chronology. Even verified instant dates only set `chronology_ready`, never eligibility: **all** accepted records are forcibly `hypothesis_only`, `promotion_allowed:false`, `backtest_eligible:false`. Labels are not proof of evidence, current applicability or a tradable edge. Relation and related_claim_ids are retained as unverified exporter assertions, not interpreted as approval or automatic supersession; contradictory claims remain separate records for later human review.

The separate review gate would need independent source confirmation, rights/consent, verified timeline, a specified falsifiable hypothesis, manually approved data contract and isolated test before any strategy research. The adapter intentionally implements no approval/release or live-trading path.

Tests: `node --test test/video_ideas.test.mjs`; synthetic fixtures only. Full repository suite: `npm test`.
