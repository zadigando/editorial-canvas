-- MM Editorial — Client Long-Form Content Slice 1A: Organization body
-- persistence + revision foundation.
--
-- Adds a canonical EditorialDocument body to Organization drafts and
-- revisions, kept as columns entirely separate from the existing
-- metadata_json/organization_json and their content_fingerprint semantics —
-- nothing about the existing fingerprint's meaning is redefined.
--
-- body_json gets a literal, constant JSON default (the canonical empty
-- Organization body — see content/validation/organization-body.ts) so every
-- existing row, without a rewrite, already has a real, parseable body: no
-- NULL-body special case anywhere in the application. body_fingerprint on
-- organization_revisions has no such default (a SHA-256 digest cannot be a
-- SQL literal computed at migration time); existing revisions get NULL
-- there, and application code interprets that NULL deterministically as the
-- canonical empty body's own fingerprint (computed once, in the app layer,
-- from the exact same literal used as the body_json default above) — never
-- as "no fingerprint"/"always changed".
ALTER TABLE organization_drafts
  ADD COLUMN body_json TEXT NOT NULL DEFAULT '{"version":2,"blocks":[]}';

ALTER TABLE organization_revisions
  ADD COLUMN body_json TEXT NOT NULL DEFAULT '{"version":2,"blocks":[]}';
ALTER TABLE organization_revisions ADD COLUMN body_fingerprint TEXT;
