# Contact tel-link repair — temporary Worker bridge

**Disposable.** This Worker exists only to give the already-approved
`../repair-tel-links-core.ts` (`runContactTelRepair()`) native D1 access to
the real client-review database, because a local Miniflare CLI
(`../repair-tel-links-cli.ts`) is intentionally incapable of reaching
production. It duplicates no business logic — `worker.ts` only adds auth,
target-set validation, and route dispatch around the same core the local
CLI already uses and the same tests already cover.

It is **not** the `mm-editorial` application Worker, has no routes, no
custom domain, no cron, and binds only `EDITORIAL_DB` (no R2). Nothing in
this repository deploys, provisions a secret for, or deletes this Worker
automatically — every step below is manual and operator-driven.

## Files

- `protocol.ts` — shared request/response types and target-set validation
  (exactly 23 targets, sequences 1..23, no duplicates, sequence 1 pinned to
  the known gold contentId) + a SHA-256 digest of the target array, reused
  identically by both sides so there is one safety gate, not two.
- `worker.ts` — the Worker itself. Auth → route → target validation → digest
  check → `runContactTelRepair()`. Never queries D1 for "all Releases"; acts
  only on the exact targets supplied.
- `wrangler.jsonc` — this Worker's own config (`mm-editorial-release-tel-repair-once`,
  D1-only, workers.dev only). Independent of `.wrangler/production.jsonc`
  and the main Worker's config — never merged with either.
- `client-cli.ts` — local operator CLI. Resolves the 23 targets locally via
  `../batch-identity.ts` (never sends a Gmail message ID or body/contact
  text), validates them, and calls the deployed Worker.

## Operator flow

1. **Deploy the temporary Worker** (from this directory):
   ```
   npx wrangler@4.130.0 deploy --config wrangler.jsonc
   ```
2. **Set the one-time token secret** (never tracked; pick a fresh random value):
   ```
   npx wrangler@4.130.0 secret put RELEASE_TEL_REPAIR_TOKEN --config wrangler.jsonc
   ```
3. **Run dry-run** and inspect the result:
   ```
   RELEASE_TEL_REPAIR_TOKEN=<token> node client-cli.ts dry-run \
     --worker-url https://mm-editorial-release-tel-repair-once.<subdomain>.workers.dev
   ```
4. **Inspect the report.** `would-change` items are expected and are not a
   failure by themselves; a non-zero exit or any `missing`/`invalid`/
   `save-failed`/structurally-inequivalent item means stop and investigate
   before proceeding.
5. **Only after explicit human approval**, run apply:
   ```
   RELEASE_TEL_REPAIR_TOKEN=<token> node client-cli.ts apply \
     --worker-url https://mm-editorial-release-tel-repair-once.<subdomain>.workers.dev
   ```
   If any item comes back `save-failed`, the CLI reports it and stops —
   do not re-run apply blindly; investigate the concurrency conflict first.
6. **Run dry-run again** and confirm every item is `no-change` (no more
   `would-change`), proving the repair is complete and idempotent.
7. **Delete the temporary Worker:**
   ```
   npx wrangler@4.130.0 delete --config wrangler.jsonc
   ```
8. **Remove local token material** (shell history, any `--token-file` used,
   the `RELEASE_TEL_REPAIR_TOKEN` environment variable).

## Safety properties preserved unchanged from the core

- Only `services.drafts.get` / `services.drafts.save` are ever called —
  never raw SQL, never a published-revision write, never a publish.
- `drafts.save` uses the exact same optimistic-concurrency `expectedVersion`
  check as every other save path in this codebase; a concurrency conflict
  reports `save-failed` and is never auto-retried.
- Metadata is copied through unchanged; only `document` changes.
- Idempotent: an already-repaired item is detected as `no-change` on any
  later run, dry-run or apply.
