import type { Case, OrganizationReference } from "./archive.ts";
import type { EditorialDocument } from "./document.ts";

export type CaseOrganizationSnapshot = OrganizationReference & {
  displayName: string;
  publicPath: string | null;
};

/** Complete immutable Case publication material. Organization display values
 * are snapshotted here so later mutable Organization edits cannot rewrite a
 * published Case's historical meaning. */
export type CaseRevisionContent = {
  case: Case;
  document: EditorialDocument;
  organizations: CaseOrganizationSnapshot[];
};
