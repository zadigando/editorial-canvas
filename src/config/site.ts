/**
 * Configuração geral do site.
 * Contatos e redes sociais permanecem VAZIOS até que dados oficiais
 * sejam fornecidos pela cliente (ver PENDING_CONTENT.md).
 * Nunca inventar e-mail, telefone, endereço ou perfis sociais.
 */

export type ContactLink = {
  label: string;
  value: string;
  href: string;
};

export type SocialLink = {
  label: string;
  href: string;
};

export const siteConfig = {
  name: "MM Editorial",
  legalName: "Araújo e Cassane Editores Associados Ltda - ME",
  legalCompany: {
    name: "Araújo e Cassane Editores Associados Ltda. – ME",
    cnpj: "07.242.273/0001-91",
  },
  locale: "pt-BR",
  /** Domínio definitivo pendente — ver DNS_CUTOVER.md */
  url: "https://mmeditorial.com.br",
  description:
    "Agência boutique de comunicação corporativa e assessoria de imprensa. Mais de uma década ao lado de grandes histórias.",
  /** Preenchido apenas com meios de contato oficiais. */
  contacts: [] as ContactLink[],
  socials: [] as SocialLink[],
  /** Links de política — adicionar quando os documentos existirem. */
  legalLinks: [] as { label: string; href: string }[],
} as const;

export const navigation = [
  { label: "MM", to: "/" },
  { label: "Clientes", to: "/clientes" },
  { label: "Cases", to: "/cases" },
  { label: "Eventos", to: "/eventos" },
  { label: "Releases", to: "/releases" },
  { label: "Blog", to: "/blog" },
] as const;
