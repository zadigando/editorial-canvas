import type { Event, OrganizationReference } from "./archive.ts";
import type { EditorialDocument } from "./document.ts";

export type EventOrganizationSnapshot = OrganizationReference & {
  displayName: string;
  publicPath: string | null;
};

/** Complete immutable Event publication material. Organization display values
 * are snapshotted here so later mutable Organization edits cannot rewrite a
 * published Event's historical meaning — same discipline as CaseRevisionContent. */
export type EventRevisionContent = {
  event: Event;
  document: EditorialDocument;
  organizations: EventOrganizationSnapshot[];
};
