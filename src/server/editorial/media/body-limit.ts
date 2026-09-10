export class BodyTooLargeError extends Error {}

/**
 * True streaming enforcement: aborts the instant the running byte count
 * exceeds `maxBytes`, regardless of what Content-Length claimed — or
 * omitted entirely, as a chunked-transfer request can — never fully
 * buffers an oversized body first and checks only after the fact. Pairs
 * with an upstream Content-Length fast-reject (see admin/media-upload.ts)
 * for the common case where the declared size alone is already enough to
 * reject a request without reading any of the body.
 */
export async function readBoundedBody(request: Request, maxBytes: number): Promise<Uint8Array> {
  const body = request.body;
  if (!body) return new Uint8Array(0);
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) throw new BodyTooLargeError(`Body exceeds ${maxBytes} bytes`);
      chunks.push(value);
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  const result = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return result;
}
