/** Isolated Slice 01 contracts. Active CMS types/consumers do not use these yet. */
export type RevisionIdentity = { contentId: string; revisionId: string };

export type Provenance =
  | { system: "native" }
  | {
      system: "wordpress";
      sourceSite: string;
      sourceType: string;
      sourceId: number;
      originalUrl: string;
      originalPublishedAt?: string | undefined;
      originalModifiedAt?: string | undefined;
      extractedAt: string;
      /** Importer-only source evidence. Normal CMS revision creation stays native. */
      originalSlug?: string | undefined;
      sourceFingerprintSha256?: string | undefined;
      snapshotFingerprintSha256?: string | undefined;
    }
  | {
      system: "external";
      sourceSystem: string;
      sourceId: string;
      originalUrl?: string | undefined;
      extractedAt: string;
    };

/** Authorization for exactly one immutable revision; not an identity/permissions service. */
export type PublicationAuthorization = RevisionIdentity & {
  approvedAt: string;
  /** Effective NEW-site publication time, not the original WordPress date. */
  publishAt: string;
};

export type RevisionCandidate = {
  identity: RevisionIdentity;
  provenance: Provenance;
  /** Archived means retained/read-only, not withdrawn or simply old. */
  availability: "active" | "archived" | "withdrawn";
  authorization?: PublicationAuthorization | undefined;
};

/** Delivery inputs supplied by a trusted adapter, not editorial state on an entity. */
export type PublicationInput = {
  revision: RevisionCandidate;
  exposure: "standard" | "fixture" | "presentation";
  channel: "development" | "presentation" | "public";
  now: string;
  includeFixtures?: boolean | undefined;
};

export type PublicationDecision =
  | { outcome: "allowed"; basis: "authorized" | "fixture" | "presentation" }
  | {
      outcome: "denied";
      reason:
        "withdrawn" | "fixture-restricted" | "presentation-only" | "unauthorized" | "scheduled";
    }
  | { outcome: "invalid"; issues: { path: string; message: string }[] };
