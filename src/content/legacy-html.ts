/** Source HTML remains immutable in the archive sidecar. Presentation occurs
 * only inside a sandboxed, opaque-origin frame with its own restrictive CSP. */
export function historicalSrcDoc(renderedHtml: string): string {
  const csp = "default-src 'none'; script-src 'none'; object-src 'none'; frame-src 'none'; " +
    "form-action 'none'; base-uri 'none'; img-src https://mmeditorial.com.br data:; style-src 'unsafe-inline'";
  return '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="' +
    csp + '"></head><body>' + renderedHtml + '</body></html>';
}
