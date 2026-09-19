import { createFileRoute } from "@tanstack/react-router";
import { communicationServices } from "@/config/communication-services";
import { Reveal } from "@/components/editorial/Reveal";
import { buildServicesSeo } from "@/seo/services";
import { buildPageMeta } from "@/seo/meta";
import { cn } from "@/lib/utils";

type PageMeta = ReturnType<typeof buildPageMeta>["meta"];

export const Route = createFileRoute("/servicos")({
  head: () => {
    const page = buildServicesSeo({
      development: import.meta.env.DEV,
      presentation: import.meta.env.VITE_PRESENTATION_MODE === "true",
      staging: import.meta.env.VITE_STAGING_MODE === "true",
    });
    return {
      // See src/routes/index.tsx's identical cast: "script:ld+json" is a
      // real, documented TanStack Router head() feature this pinned
      // version's own meta typing doesn't model.
      meta: page.meta as unknown as PageMeta,
      links: page.links,
    };
  },
  component: ServicosPage,
});

/**
 * /servicos — página institucional dedicada às 10 frentes de comunicação
 * oficiais da MM Editorial ("Communication Services" round). A Home
 * (CapabilityStrip) continua compacta de propósito: cada termo lá é um
 * link real para a seção correspondente aqui, nunca um acordeão/modal
 * embutido na própria faixa laranja. Fonte única de dados — nenhum nome/
 * descrição é duplicado manualmente; ver config/communication-services.ts.
 *
 * Estrutura deliberadamente simples: um H1, um índice compacto de âncoras
 * e as 10 seções renderizadas diretamente no documento (sem
 * accordion/tabs/modal escondendo o corpo), cada uma com um H2 real e um
 * id de âncora estável. Sem fotos de banco, estatística fabricada,
 * depoimento, ícone por serviço, gradiente ou card genérico — o próprio
 * texto oficial é o conteúdo. Reaproveita a mesma linguagem visual do
 * resto da publicação (`shell`, `chapter-marker`/`chapter-number`,
 * `body-text`, `Reveal`) em vez de um template de landing page novo.
 *
 * `scroll-mt-24`/`md:scroll-mt-28` em cada seção evita que o H2 fique
 * escondido atrás do cabeçalho sticky (`h-16`/`md:h-20`, ver Header.tsx)
 * ao navegar direto para `/servicos#<id>`, seja pelo índice desta própria
 * página, seja vindo de outra rota (Home) ou de acesso direto por URL.
 *
 * Polish round (visual only, copy/architecture untouched): o H1 usa
 * `display-lg` (não mais `display-xl`) — em telas largas, `display-xl`
 * (até 8.5rem) forçava um bloco muito alto (~5 linhas); `display-lg` é o
 * mesmo registro já usado por títulos de seção fortes no site (ex.: "Uma
 * equipe para cada necessidade" na Home, o H2 de Contato em /quem-somos),
 * aqui reaproveitado como H1 de página — ainda a maior tipografia da
 * página, ainda alinhado à esquerda. Um ajuste seguinte removeu o limite
 * `max-w-5xl` da coluna do H1 — o título usa a largura cheia do `shell`
 * (mesma largura de página do resto do conteúdo), sem uma coluna estreita
 * artificial. O índice de serviços deixou de usar `editorial-grid` (que
 * distribuía os 10 itens em 4+4+2, lendo como desbalanceado) por uma grade
 * dedicada `grid-cols-2 lg:grid-cols-5` — sempre 2 colunas/5 linhas em
 * mobile/tablet, 5 colunas/2 linhas em desktop, nunca uma linha órfã.
 *
 * Photo integration round: as 10 fotos reais da cliente (ver o comentário
 * de topo de communication-services.ts) entram como o mesmo par
 * texto+imagem já estabelecido em routes/index.tsx (capítulo 01/Quem
 * Somos) — `lg:col-span-6` para o texto, `lg:col-span-5` para a imagem,
 * uma coluna de respiro entre eles — nunca banners em largura total, nunca
 * cards com sombra/borda arredondada/gradiente. A alternação
 * ímpar-texto|foto / par-foto|texto em desktop é só posicionamento CSS
 * (`lg:col-start-*` explícito em cada item do grid) — a ORDEM NO DOM
 * continua sempre heading → descrição → imagem para todo serviço, então
 * teclado/leitor de tela nunca veem uma ordem diferente da visual em
 * mobile/tablet, onde não há alternação (empilhado, foto sempre depois do
 * texto). Cada imagem usa `loading="lazy"` (nunca as 10 de uma vez) e
 * `width`/`height` reais (ver `dimensions` em communication-services.ts) —
 * nunca inventados. Recorte compartilhado `aspect-[8/5]` para as 9 fotos
 * paisagem (mesma proporção já usada em fotos editoriais de index.tsx/
 * quem-somos.tsx); a única foto retrato (`comunicacao-interna`) usa
 * `aspect-[4/5]` em vez disso — forçá-la em 8:5 descartaria a maior parte
 * do enquadramento vertical (ver `orientation` no tipo compartilhado).
 *
 * Alignment microfix: as duas células de cada seção também levam
 * `lg:row-start-1` explícito (mesma convenção já usada em ArticlePage.tsx/
 * CasePage.tsx/EventPage.tsx para um par texto+imagem). Sem isso, nas linhas
 * par-foto|texto o bloco de texto (primeiro no DOM) recebia `col-start-7`
 * e o cursor de auto-placement do CSS Grid avançava para a coluna 13; como
 * a imagem (segunda no DOM) tem `col-start-1` — um valor menor que o
 * cursor —, o algoritmo de auto-placement a empurrava para uma nova linha
 * implícita, abrindo um vão vazio grande acima da foto. Fixar as duas
 * células na mesma `row-start-1` elimina esse comportamento incidental do
 * Grid sem tocar em `order`/DOM/alternação/`self-end`/`justify-end`.
 */
function ServicosPage() {
  return (
    <main className="pt-16 md:pt-20">
      <div className="shell">
        <Reveal>
          <h1 className="display-lg">As frentes de comunicação da MM Editorial</h1>
        </Reveal>
      </div>

      <nav
        aria-label="Índice de serviços"
        className="shell mt-14 border-t border-rule pb-8 pt-8 md:mt-20 md:pb-10 md:pt-10"
      >
        <ol className="grid grid-cols-2 gap-x-[var(--grid-gutter)] gap-y-5 lg:grid-cols-5 lg:gap-y-6">
          {communicationServices.map((service, index) => (
            <li key={service.id}>
              <a
                href={`#${service.id}`}
                className="thread-hover-row flex items-baseline gap-2 pb-1 text-base font-semibold"
              >
                <span aria-hidden className="meta shrink-0 text-sm text-brand-accent">
                  {String(index + 1).padStart(2, "0")}
                </span>
                {service.label}
              </a>
            </li>
          ))}
        </ol>
      </nav>

      {communicationServices.map((service, index) => {
        // Ímpar (01, 03, ...) = texto | foto; par (02, 04, ...) = foto | texto.
        // Só troca posição via col-start explícito — a ordem no DOM (texto,
        // depois imagem) nunca muda, então a alternação é puramente visual.
        const photoLeadsOnDesktop = index % 2 === 1;
        return (
          <section
            key={service.id}
            id={service.id}
            aria-labelledby={`${service.id}-heading`}
            className="shell scroll-mt-24 border-t border-rule py-10 md:scroll-mt-28 md:py-14"
          >
            <div className="editorial-grid">
              <Reveal
                className={cn(
                  "col-span-4 md:col-span-6 lg:col-span-6 lg:row-start-1",
                  photoLeadsOnDesktop && "lg:col-start-7",
                )}
              >
                <div className="flex items-baseline gap-4">
                  <span className="chapter-marker chapter-number shrink-0 text-brand-accent">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  <h2 id={`${service.id}-heading`} className="chapter-marker">
                    {service.label}
                  </h2>
                </div>
                {/* Polish round (Marcel): body-text lia pequeno demais para
                    parágrafos longos — text-[1.125rem] soma-se a body-text
                    (preserva seu line-height/peso/tracking), um degrau
                    discreto de legibilidade, nunca um salto dramático de
                    escala. */}
                <p className="body-text mt-6 max-w-3xl text-[1.125rem] text-muted-foreground">
                  {service.description}
                </p>
              </Reveal>
              <Reveal
                delay={80}
                className={cn(
                  "col-span-4 mt-8 md:col-span-6 lg:col-span-5 lg:row-start-1 lg:mt-0",
                  photoLeadsOnDesktop ? "lg:col-start-1" : "lg:col-start-8",
                )}
              >
                <img
                  src={service.image.src}
                  alt={service.image.alt}
                  width={service.image.dimensions.width}
                  height={service.image.dimensions.height}
                  loading="lazy"
                  decoding="async"
                  className={cn(
                    "w-full object-cover",
                    service.image.orientation === "portrait" ? "aspect-[4/5]" : "aspect-[8/5]",
                  )}
                />
              </Reveal>
            </div>
          </section>
        );
      })}
    </main>
  );
}
