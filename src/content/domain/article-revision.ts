import type { Article } from "./archive.ts";
import type { EditorialDocument } from "./document.ts";
import type { RevisionIdentity } from "./publication.ts";

export type BodyTrace = {
  sourceKey: string;
  sourceRevision: string;
  normalizationVersion: string;
  inputFingerprint: string;
};
export type ReadinessState = "ready" | "review-required" | "blocked";
export type DocumentRevisionArtifact = {
  identity: RevisionIdentity;
  document: EditorialDocument;
  trace: BodyTrace;
  normalizationStatus: "complete" | "review-required" | "blocked";
};
/** Immutable expected record supplied by a trusted revision registry/adapter, not by a body. */
export type DocumentRevisionBinding = {
  version: 1;
  identity: RevisionIdentity;
  metadataFingerprint: string;
  bodyFingerprint: string;
  traceFingerprint: string;
  normalizationStatus: DocumentRevisionArtifact["normalizationStatus"];
};
export type ArticleRevisionContent = {
  article: Article;
  body: DocumentRevisionArtifact;
  binding: DocumentRevisionBinding;
  assemblyId: string;
};
export type AssemblyDiagnostic = {
  code: string;
  path: string;
  severity: "warning" | "error";
  message: string;
};
export type ArticleAssemblyResult =
  | { valid: true; value: ArticleRevisionContent; diagnostics: [] }
  | { valid: false; diagnostics: AssemblyDiagnostic[] };
/** Auditable observations, not approval credentials. Fingerprint identifies the cited record. */
export type ReviewEvidenceBasis = {
  record: string;
  fingerprint: string;
  locator: string;
  fact: string;
};
export type ReviewEvidenceAspect = {
  aspect: string;
  state: ReadinessState;
  basis: ReviewEvidenceBasis[];
};
/** Trusted review evidence, scoped to the exact assembly. No roles/workflow/storage modeled. */
export type ArticleReviewEvidence = {
  assemblyId: string;
  /** Can resolve normalization warnings, never a blocked/partial normalized document. */
  normalization?: ReadinessState | undefined;
  media: {
    target: string;
    source: ReadinessState;
    accessibility: ReadinessState;
    rights: ReadinessState;
    delivery: ReadinessState;
  }[];
  checks: {
    category: "accessibility" | "media" | "editorial";
    state: ReadinessState;
    code: string;
    path: string;
    message: string;
    /** Opt-in substantiation; existing trusted review adapters remain compatible. */
    evidenceRequired?: true | undefined;
    aspects?: ReviewEvidenceAspect[] | undefined;
  }[];
};
