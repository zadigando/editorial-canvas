/**
 * Configuração geral do site.
 * Dados oficiais de contato fornecidos pela cliente.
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
  /** Domínio definitivo pendente — DNS_CUTOVER.md nunca existiu neste
   * repositório; o checklist real de corte é PENDING_CONTENT.md §6 (Final
   * cutover checklist). */
  url: "https://mmeditorial.com.br",
  description:
    "Comunicação corporativa com raiz jornalística: estratégia, imprensa e marca para histórias bem contadas, com os sócios sempre por perto.",
  /** Preenchido apenas com meios de contato oficiais. Fechamento ABAV:
   * Marcel pediu um CTA de WhatsApp visualmente proeminente; a seam ficou
   * pronta primeiro (routes/index.tsx procura por `label === "WhatsApp"`
   * aqui e renderiza um CTA proeminente automaticamente quando existir),
   * sem número inventado. MICROFIX de fotos + contatos: a cliente forneceu
   * o número oficial — `wa.me/5511993693707` — preenchendo essa mesma
   * seam sem nenhuma outra mudança de código necessária. */
  contacts: [
    { label: "E-mail", value: "marta@mmeditorial.com.br", href: "mailto:marta@mmeditorial.com.br" },
    { label: "WhatsApp", value: "+55 11 99369-3707", href: "https://wa.me/5511993693707" },
  ] as ContactLink[],
  address: {
    street: "Rua Jabiaçú, 30 - Vila Prudente",
    postalCode: "03275-060",
    city: "São Paulo",
    state: "SP",
  },
  socials: [
    { label: "Facebook", href: "https://www.facebook.com/mmeditorial#" },
    { label: "X / Twitter", href: "https://x.com/mmeditorial" },
    { label: "Instagram", href: "https://www.instagram.com/mmeditorial/" },
  ] as SocialLink[],
  /** Links de política — adicionar quando os documentos existirem. */
  legalLinks: [] as { label: string; href: string }[],
} as const;

/**
 * `hash` marca um item como âncora dentro do próprio destino (`to`), não
 * uma rota separada. "Quem somos" segue apontando para a rota própria
 * `/quem-somos` (destino institucional mais profundo) em vez de uma âncora
 * na Home. "O que fazemos" apontava para a âncora `#o-que-fazemos` na
 * própria Home (`CapabilityStrip`) até a rodada "Communication Services":
 * agora que existe um destino institucional real e completo para cada
 * frente de comunicação, aponta para a página dedicada `/servicos` — a
 * âncora `#o-que-fazemos` na Home continua existindo (id da própria
 * `CapabilityStrip`), só deixou de ser o destino da navegação. O logotipo
 * já linka para "/" — por isso "MM" não é mais um item de navegação
 * próprio aqui, seria redundante. Todo item carrega `hash` (mesmo que
 * `undefined`) para que o array tenha um formato uniforme e previsível em
 * quem o consome.
 */
/**
 * "Serviços" no lugar de "Eventos" (polish round, Marcel) — TEMPORÁRIO,
 * enquanto o inventário de Eventos publicados continua vazio. A rota
 * `/eventos` continua existindo, publicada e intocada (ver Header.tsx/
 * routes/eventos.tsx) — só deixou de ter um item de navegação de
 * primeiro nível apontando para ela.
 *
 * Este array já continha "O que fazemos" apontando para o mesmo destino
 * (`/servicos`, ver comentário acima) — trocar "Eventos" por um segundo
 * item "Serviços" também para `/servicos` duplicaria o destino no mesmo
 * array. Em vez disso, "O que fazemos" e "Eventos" se fundem neste único
 * item "Serviços": mesmo destino de antes, um só rótulo, nenhum destino
 * duplicado, nenhuma segunda lista de navegação introduzida só para esta
 * troca temporária.
 *
 * "Cases" removido (feedback de Marcel, rodada de revisão): a área
 * dedicada não terá tempo de ser expandida/refinada antes desta rodada,
 * então o item de navegação de primeiro nível some TEMPORARIAMENTE. A
 * rota `/cases`, a rota de detalhe, o conteúdo, o CMS/admin e o Case da
 * FOTON continuam intocados — Cases só deixa de ter um item aqui (e no
 * drawer móvel/rodapé, que compartilham este mesmo array). Cases
 * continua acessível onde já era referenciado a partir de Clientes.
 */
export const navigation = [
  { label: "Quem somos", to: "/quem-somos", hash: undefined },
  { label: "Serviços", to: "/servicos", hash: undefined },
  { label: "Clientes", to: "/clientes", hash: undefined },
  { label: "Releases", to: "/releases", hash: undefined },
  { label: "Blog", to: "/blog", hash: undefined },
] as const;

/**
 * IA do cabeçalho DESKTOP — evolução da IA original (MM / Clientes /
 * Cases / Eventos / Releases / Blog), não substituição dela: os mesmos
 * seis destinos permanecem, só com "Quem somos" adicionado como novo
 * item (a âncora que a evolução introduziu). "O que fazemos" e "Em
 * circulação" ficaram de fora do topo — a CapabilityStrip mantém sua
 * própria âncora `#o-que-fazemos` internamente, ela só não precisa ser
 * um item de navegação de primeiro nível. `navigation` acima continua
 * completa e é quem alimenta o rodapé e o drawer móvel.
 *
 * Eventos é requisito confirmado do cliente: a rota `/eventos` continua
 * real e publicada (Slice D, nunca o placeholder `ChapterInProgress`),
 * `PUBLIC_NOINDEX` e fora do sitemap até ter pelo menos um Evento
 * publicado — ver PENDING_CONTENT.md. Polish round (Marcel), TEMPORÁRIO
 * enquanto esse inventário continuar vazio: o item de navegação que
 * apontava para `/eventos` vira "Serviços" → `/servicos` (mesma troca
 * aplicada a `navigation` acima, ver seu comentário) — a rota `/eventos`
 * em si não é tocada, só deixa de ter um item de primeiro nível.
 *
 * "Cases" removido (feedback de Marcel, rodada de revisão) — mesma
 * troca TEMPORÁRIA aplicada a `navigation` acima, ver seu comentário
 * para o racional completo. Rota, conteúdo, CMS/admin e Case da FOTON
 * seguem intocados; só o item de primeiro nível some daqui.
 */
export const primaryNavigation = [
  { label: "Quem somos", to: "/quem-somos", hash: undefined },
  { label: "Clientes", to: "/clientes", hash: undefined },
  { label: "Serviços", to: "/servicos", hash: undefined },
  { label: "Releases", to: "/releases", hash: undefined },
  { label: "Blog", to: "/blog", hash: undefined },
] as const;

/**
 * CTA in-page para o capítulo de Contato da Home — usado por /quem-somos
 * (rota mais profunda, sem canal de contato próprio) para levar de volta
 * ao capítulo de Contato. Não é mais o que o cabeçalho usa (ver
 * `headerConversionCta` abaixo) — os dois divergiram de propósito: aqui é
 * navegação in-page, ali é uma ação de conversão direta.
 */
export const contactCta = { label: "Fale com a MM Editorial", to: "/", hash: "contato" } as const;

/**
 * CTA de conversão do cabeçalho — ação direta, não mais uma âncora de
 * rolagem até o capítulo de Contato. QA apontou que o CTA comercial mais
 * visível do site (persistente, sempre à vista) só rolava a Home até uma
 * seção, em vez de converter de fato.
 *
 * Contact follow-up (Marcel): passa a abrir o WhatsApp oficial, não mais
 * o e-mail — mesmo padrão de canal usado no Contato da Home. `href`
 * deriva do mesmo contato oficial já configurado em `contacts` acima —
 * nunca um número/URL de WhatsApp hardcoded numa segunda fonte — e fica
 * `undefined` (o cabeçalho simplesmente não renderiza o CTA) se nenhum
 * contato de WhatsApp oficial estiver configurado, mesma disciplina que
 * ContactLinks já aplica silenciosamente.
 */
export const headerConversionCta = {
  label: "Fale com a MM Editorial",
  href: siteConfig.contacts.find((contact) => contact.label === "WhatsApp")?.href,
} as const;

/**
 * `exactOptionalPropertyTypes` proíbe passar `hash={undefined}` a
 * `<Link>` — o prop precisa estar ausente, não presente-e-vazio. Usado
 * por Header e Footer ao espalhar `{...hashLinkProps(item.hash)}` em
 * cada link de `navigation`/`contactCta`, em vez de repetir a checagem.
 */
export function hashLinkProps(hash?: string) {
  return hash ? ({ hash, hashScrollIntoView: true } as const) : {};
}
