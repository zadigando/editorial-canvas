/**
 * Configuração de marca.
 *
 * ATENÇÃO: a paleta e a tipografia oficiais AINDA NÃO FORAM FORNECIDAS.
 * Os valores em uso são neutros de desenvolvimento e vivem em src/styles.css
 * (tokens --brand-*). Não assumir laranja/preto como paleta final.
 */

export const BRAND_PALETTE_CONFIGURED = false;
export const BRAND_TYPOGRAPHY_CONFIGURED = false;

export const brandTokens = [
  "--brand-primary",
  "--brand-secondary",
  "--brand-accent",
  "--brand-background",
  "--brand-surface",
  "--brand-ink",
  "--brand-muted",
  "--brand-border",
] as const;

export const typographyRoles = {
  display: "--font-family-display",
  body: "--font-family-body",
  meta: "--font-family-meta",
} as const;

if (import.meta.env.DEV && !BRAND_PALETTE_CONFIGURED) {
  // eslint-disable-next-line no-console
  console.info(
    "[MM Editorial] DEV PALETTE em uso — paleta oficial pendente de entrega da cliente.",
  );
}
