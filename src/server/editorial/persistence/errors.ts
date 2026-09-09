/**
 * Never trust JSON loaded from D1 merely because this application wrote it
 * (see src/server/editorial/README.md). Every repository boundary that
 * deserializes a persisted row throws this rather than returning malformed
 * content deeper into the application.
 */
export class CorruptPersistedDataError extends Error {
  constructor(where: string, cause: unknown) {
    super(`Corrupt persisted data at ${where}`);
    this.name = "CorruptPersistedDataError";
    this.cause = cause;
  }
}
