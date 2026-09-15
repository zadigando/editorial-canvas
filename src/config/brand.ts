/**
 * Configuração de marca.
 *
 * Paleta e tipografia oficiais, extraídas da logo entregue pela cliente:
 *  - Laranja #FF8300 e preto #000000 (amostragem de pixel direto do arquivo).
 *  - Serifada de alto contraste (DM Serif Display, peso único 400) para
 *    destaque/wordmark verbal; grotesca (Inter) para corpo, meta e
 *    navegação — padronização pedida por Marta na rodada de feedback ABAV
 *    (antes: Playfair Display para destaque, mono do sistema para meta).
 *  - Terracota (--brand-terracotta) como tom de apoio, combinado ao
 *    laranja/preto oficiais a pedido de Marta — valor proposto, não um
 *    HEX fornecido pela cliente (ver o comentário completo em styles.css).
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
  "--brand-terracotta",
] as const;

export const typographyRoles = {
  display: "--font-family-display",
  body: "--font-family-body",
  meta: "--font-family-meta",
} as const;
