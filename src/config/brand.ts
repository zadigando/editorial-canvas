/**
 * Configuração de marca.
 *
 * Paleta e tipografia oficiais, extraídas da logo entregue pela cliente:
 *  - Laranja #FF8300 e preto #000000 (amostragem de pixel direto do arquivo).
 *  - Serifada de alto contraste (família Playfair Display) para destaque,
 *    lida na wordmark da logo; grotesca (Inter) mantida para corpo e meta.
 *
 * Os valores reais vivem em src/styles.css (tokens --brand-*, --font-family-*).
 * Uso do laranja: acento editorial pontual — nunca cor de fundo extensa.
 * Ver o comentário no topo de styles.css para a divisão entre
 * --brand-primary (laranja vívido, uso decorativo/preenchimento) e
 * --brand-accent (laranja escurecido, contraste AA para texto/UI real).
 */

export const BRAND_PALETTE_CONFIGURED = true;
export const BRAND_TYPOGRAPHY_CONFIGURED = true;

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
