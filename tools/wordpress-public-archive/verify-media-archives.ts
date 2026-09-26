/** Verifies the recovered media tar parts IN PLACE: whole-part SHA-256
 * against the recovery export manifest, then every member's SHA-256/size
 * against the migration plan. Nothing is extracted, nothing is written except
 * the JSON report. A truncated part verifies the members it fully contains
 * and reports the rest as unavailable — never as present. */
import { createHash } from "node:crypto";
import { closeSync, openSync, readFileSync, readSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { ArchivePlan } from "./core.ts";

export type MemberHash = { sha256: string; size: number; part: string };
export type PartResult = { filename: string; bytes: number; sha256: string;
  manifestSha256: string | null; manifestMatches: boolean; complete: boolean; members: number };

const field = (b: Buffer, start: number, len: number) =>
  b.subarray(start, start + len).toString("utf8").replace(/\0.*$/s, "");
const octal = (b: Buffer, start: number, len: number) =>
  Number.parseInt(field(b, start, len).trim() || "0", 8);

/** Minimal ustar reader (regular files, pax `path=` and GNU `L` long names). */
export function hashTarMembers(file: string): { members: Record<string, MemberHash>; complete: boolean } {
  const fd = openSync(file, "r");
  const total = statSync(file).size;
  const members: Record<string, MemberHash> = {};
  const header = Buffer.alloc(512);
  const chunk = Buffer.alloc(1 << 20);
  let offset = 0;
  let pendingName: string | null = null;
  try {
    for (;;) {
      if (readSync(fd, header, 0, 512, offset) < 512) return { members, complete: false };
      if (header.every((x) => x === 0)) return { members, complete: true };
      const size = octal(header, 124, 12);
      const type = String.fromCharCode(header[156] ?? 0);
      const dataStart = offset + 512;
      const next = dataStart + Math.ceil(size / 512) * 512;
      if (dataStart + size > total) return { members, complete: false };
      if (type === "x" || type === "L") {
        const body = Buffer.alloc(size);
        readSync(fd, body, 0, size, dataStart);
        pendingName = type === "L" ? body.toString("utf8").replace(/\0.*$/s, "")
          : (/(?:^|\n)\d+ path=([^\n]*)\n/.exec(body.toString("utf8"))?.[1] ?? pendingName);
      } else if (type === "0" || type === "\0") {
        const prefix = field(header, 345, 155);
        const name = pendingName ?? (prefix ? `${prefix}/${field(header, 0, 100)}` : field(header, 0, 100));
        pendingName = null;
        const hash = createHash("sha256");
        for (let done = 0; done < size;) {
          const n = readSync(fd, chunk, 0, Math.min(chunk.length, size - done), dataStart + done);
          if (n <= 0) return { members, complete: false };
          hash.update(chunk.subarray(0, n));
          done += n;
        }
        members[name] = { sha256: hash.digest("hex"), size, part: path.basename(file) };
      } else pendingName = null;
      offset = next;
    }
  } finally { closeSync(fd); }
}

export type MemberLocation = { part: string; file: string; offset: number; size: number };

/** Header-only walk (no data hashed): where each regular member's bytes sit. */
export function indexTarMembers(file: string): { members: Record<string, MemberLocation>; complete: boolean } {
  const fd = openSync(file, "r");
  const total = statSync(file).size;
  const members: Record<string, MemberLocation> = {};
  const header = Buffer.alloc(512);
  let offset = 0;
  let pendingName: string | null = null;
  try {
    for (;;) {
      if (readSync(fd, header, 0, 512, offset) < 512) return { members, complete: false };
      if (header.every((x) => x === 0)) return { members, complete: true };
      const size = octal(header, 124, 12);
      const type = String.fromCharCode(header[156] ?? 0);
      const dataStart = offset + 512;
      if (dataStart + size > total) return { members, complete: false };
      if (type === "x" || type === "L") {
        const body = Buffer.alloc(size);
        readSync(fd, body, 0, size, dataStart);
        pendingName = type === "L" ? body.toString("utf8").replace(/\0.*$/s, "")
          : (/(?:^|\n)\d+ path=([^\n]*)\n/.exec(body.toString("utf8"))?.[1] ?? pendingName);
      } else if (type === "0" || type === "\0") {
        const prefix = field(header, 345, 155);
        const name = pendingName ?? (prefix ? `${prefix}/${field(header, 0, 100)}` : field(header, 0, 100));
        members[name] = { part: path.basename(file), file, offset: dataStart, size };
        pendingName = null;
      } else pendingName = null;
      offset = dataStart + Math.ceil(size / 512) * 512;
    }
  } finally { closeSync(fd); }
}

export function readTarMember(location: MemberLocation): Uint8Array {
  const fd = openSync(location.file, "r");
  try {
    const bytes = Buffer.alloc(location.size);
    if (readSync(fd, bytes, 0, location.size, location.offset) !== location.size)
      throw new Error(`Short read for tar member in ${location.part}`);
    return new Uint8Array(bytes);
  } finally { closeSync(fd); }
}

export function fileSha256(file: string): string {
  const hash = createHash("sha256");
  const fd = openSync(file, "r");
  const chunk = Buffer.alloc(1 << 22);
  try { for (let n; (n = readSync(fd, chunk, 0, chunk.length, null)) > 0;) hash.update(chunk.subarray(0, n)); }
  finally { closeSync(fd); }
  return hash.digest("hex");
}

export function verifyMediaArchives(input: { tarDir: string; exportManifest: { parts: { filename: string; sha256: string }[] };
  plan: ArchivePlan }) {
  const parts: PartResult[] = [];
  const members: Record<string, MemberHash> = {};
  for (const expected of input.exportManifest.parts) {
    const file = path.join(input.tarDir, expected.filename);
    const sha = fileSha256(file);
    const read = hashTarMembers(file);
    Object.assign(members, read.members);
    parts.push({ filename: expected.filename, bytes: statSync(file).size, sha256: sha,
      manifestSha256: expected.sha256, manifestMatches: sha === expected.sha256,
      complete: read.complete, members: Object.keys(read.members).length });
  }
  const verifiedAssetKeys: string[] = [];
  const unavailable: { sourceKey: string; path: string | null; reason: string }[] = [];
  for (const op of input.plan.operations) {
    if (op.operation !== "MEDIA_UPLOAD" && op.operation !== "ASSET_ARCHIVE") continue;
    const opPath = typeof op.path === "string" ? op.path : null;
    const member = opPath ? members[opPath] : undefined;
    if (!member) unavailable.push({ sourceKey: op.source_key, path: opPath, reason: "MEMBER_NOT_IN_VERIFIED_ARCHIVE" });
    else if (member.sha256 !== op.sha256 || member.size !== op.byte_size)
      unavailable.push({ sourceKey: op.source_key, path: opPath, reason: "MEMBER_HASH_OR_SIZE_MISMATCH" });
    else verifiedAssetKeys.push(op.source_key);
  }
  return { schema: "mm-editorial.media-archive-verification.v1", parts,
    verifiedAssetKeys: verifiedAssetKeys.sort(), unavailable };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [tarDir, manifestPath, planPath, outPath] = process.argv.slice(2);
  if (!tarDir || !manifestPath || !planPath || !outPath)
    throw new Error("usage: verify-media-archives.ts <tarDir> <MEDIA_RECOVERY_EXPORT_MANIFEST.json> <plan.json> <out.json>");
  const report = verifyMediaArchives({ tarDir,
    exportManifest: JSON.parse(readFileSync(manifestPath, "utf8")),
    plan: JSON.parse(readFileSync(planPath, "utf8")) });
  writeFileSync(outPath, JSON.stringify(report, null, 2) + "\n");
  process.stdout.write(JSON.stringify({ parts: report.parts.map((p) => `${p.filename}:${p.manifestMatches ? "sha-ok" : "SHA-MISMATCH"}:${p.complete ? "complete" : "TRUNCATED"}:${p.members}`),
    verified: report.verifiedAssetKeys.length, unavailable: report.unavailable.length }, null, 1) + "\n");
}
