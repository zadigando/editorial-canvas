import { adminOperations } from "./operations.ts";

/** SSR access rejection before any admin route renders. No login flow, redirect,
 * credential echo or client data; Access owns login. Server functions also guard
 * their own operations, independently of this page boundary.
 */
export async function guardAdminRequest(): Promise<Response | undefined> {
  const session = await adminOperations.session();
  if (session.ok) return undefined;
  const status =
    session.error.code === "authentication"
      ? 401
      : session.error.code === "authorization"
        ? 403
        : 503;
  // Messages originate only from the fixed server error mapping, never user input.
  const message = session.error.message
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
  return new Response(
    `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>Acesso aos conteúdos — MM Editorial</title><style>body{margin:0;background:#fafafa;color:#111;font:16px/1.6 Arial,sans-serif}header{border-bottom:1px solid #ddd;padding:20px 6vw}img{height:28px;width:auto}main{max-width:560px;margin:64px auto;padding:0 24px}h1{font-size:26px;line-height:1.2}a{color:inherit;text-underline-offset:4px}</style></head><body><header><img src="/logo-mm.png" alt="MM Editorial"></header><main><h1>Acesso aos conteúdos</h1><p>${message}</p><a href="/admin">Tentar novamente</a> · <a href="/">Voltar ao site</a></main></body></html>`,
    {
      status,
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "private, no-store",
        "X-Robots-Tag": "noindex, nofollow",
      },
    },
  );
}
