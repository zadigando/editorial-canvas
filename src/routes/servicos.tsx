import { createFileRoute } from "@tanstack/react-router";
import { communicationServices } from "@/config/communication-services";
import { Reveal } from "@/components/editorial/Reveal";
import { buildServicesSeo } from "@/seo/services";
import { buildPageMeta } from "@/seo/meta";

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
 * `display-lg` (não mais `display-xl`) em uma coluna mais larga
 * (`max-w-5xl`, não mais `max-w-3xl`) — em telas largas, `display-xl`
 * (até 8.5rem) dentro de uma coluna de 48rem forçava um bloco muito alto
 * e estreito (~5 linhas); `display-lg` é o mesmo registro já usado por
 * títulos de seção fortes no site (ex.: "Uma equipe para cada
 * necessidade" na Home, o H2 de Contato em /quem-somos), aqui reaproveitado
 * como H1 de página — ainda a maior tipografia da página, ainda alinhado à
 * esquerda, só quebrando em 2-3 linhas em vez de 5. O índice de serviços
 * deixou de usar `editorial-grid` (que distribuía os 10 itens em 4+4+2,
 * lendo como desbalanceado) por uma grade dedicada `grid-cols-2
 * lg:grid-cols-5` — sempre 2 colunas/5 linhas em mobile/tablet, 5
 * colunas/2 linhas em desktop, nunca uma linha órfã.
 */
function ServicosPage() {
  return (
    <main className="pt-16 md:pt-20">
      <div className="shell">
        <Reveal className="max-w-5xl">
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
                className="thread-hover-row flex items-baseline gap-2 pb-1 text-sm font-semibold"
              >
                <span aria-hidden className="meta shrink-0 text-brand-accent">
                  {String(index + 1).padStart(2, "0")}
                </span>
                {service.label}
              </a>
            </li>
          ))}
        </ol>
      </nav>

      {communicationServices.map((service, index) => (
        <section
          key={service.id}
          id={service.id}
          aria-labelledby={`${service.id}-heading`}
          className="shell scroll-mt-24 border-t border-rule py-10 md:scroll-mt-28 md:py-14"
        >
          <Reveal>
            <div className="flex items-baseline gap-4">
              <span className="chapter-marker chapter-number shrink-0 text-brand-accent">
                {String(index + 1).padStart(2, "0")}
              </span>
              <h2 id={`${service.id}-heading`} className="chapter-marker">
                {service.label}
              </h2>
            </div>
            <p className="body-text mt-6 max-w-3xl text-muted-foreground">{service.description}</p>
          </Reveal>
        </section>
      ))}
    </main>
  );
}
