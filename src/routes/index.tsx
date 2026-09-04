import { createFileRoute, Link } from "@tanstack/react-router";
import {
  buildHomeStream,
  getClients,
  getHomeProofModules,
  getPeople,
} from "@/cms";
import { HeroCover } from "@/components/editorial/HeroCover";
import { AutomotiveProofSection } from "@/components/editorial/AutomotiveProofSection";
import { NarrativeSection } from "@/components/editorial/NarrativeSection";
import { PeopleHistoryMovement } from "@/components/editorial/PeopleHistoryMovement";
import { EditorialStream } from "@/components/editorial/EditorialStream";
import { ThreadSpine, ThreadRule } from "@/components/editorial/EditorialThread";
import { ContactLinks } from "@/components/layout/ContactLinks";
import { siteConfig } from "@/config/site";
import { buildPageMeta } from "@/seo/meta";
import { websiteJsonLd, organizationJsonLd } from "@/seo/structured-data";

const title = "MM Editorial — Publicação viva de histórias corporativas";
const description =
  "Agência boutique de comunicação corporativa e assessoria de imprensa. Pequena em estrutura, grande nas histórias que ajuda a contar.";

export const Route = createFileRoute("/")({
  loader: async () => {
    const [stream, clients, proofModules, people] = await Promise.all([
      buildHomeStream(),
      getClients(),
      getHomeProofModules(),
      getPeople(),
    ]);
    return { stream, clients, proofModules, people };
  },
  head: () => {
    const { meta, links } = buildPageMeta({
      title,
      description,
      indexability: "PUBLIC_INDEXABLE",
      canonicalPath: "/",
    });
    return {
      // `"script:ld+json"` is a real, documented TanStack Router feature
      // (see @tanstack/react-router/headContentUtils.tsx: it JSON.stringifies
      // and HTML-escapes the value into a safe <script type="application/ld+json">
      // tag) that this pinned version's own `head()` meta typing doesn't
      // model — it types `meta` as plain DOM `MetaHTMLAttributes`, which
      // has no "script:ld+json" member. The cast below only bridges that
      // upstream type gap; every value inside the array is still fully
      // typed by buildPageMeta/websiteJsonLd/organizationJsonLd.
      meta: [
        ...meta,
        { name: "twitter:title", content: title },
        { name: "twitter:description", content: description },
        // Homepage-only structured data — see docs/SEO.md for why these
        // two nodes live here and not on every route.
        { "script:ld+json": websiteJsonLd() },
        { "script:ld+json": organizationJsonLd() },
      ] as unknown as typeof meta,
      links,
    };
  },
  component: Home,
});

function Home() {
  const { stream, clients, proofModules, people } = Route.useLoaderData();
  const proofModule = proofModules[0];

  return (
    <main>
      {/* 01 — CAPA */}
      <HeroCover
        index="01"
        kicker="Edição contínua"
        primary="Redação"
        bridge="antes de"
        secondary="Agência"
        lede="Uma redação boutique — sócios que apuram, escrevem e atendem cada história de perto."
        media={{ mode: "art" }}
      />

      {/* 02 — EM CIRCULAÇÃO: a prova imediata da Capa. */}
      <section id="stream" className="shell pt-16 pb-8 md:pt-24 md:pb-12">
        <ThreadRule index="02" label="Em circulação" />
        <p className="lede mt-8 max-w-xl">
          Antes de qualquer coisa, a redação publica — é o que está em
          circulação agora.
        </p>
        <div className="mt-12">
          <EditorialStream items={stream} />
        </div>
      </section>

      <ThreadSpine />

      {/* 03 — A MM POR DENTRO */}
      <PeopleHistoryMovement
        index="03"
        label="A MM por dentro"
        people={people}
        originStatement="A MM Editorial nasceu da prática jornalística aplicada ao ambiente corporativo."
        originContinuation="O que entregamos não é volume de disparos — é a construção de um repertório público consistente para cada cliente."
        proximityLines={["O sócio atende.", "O sócio escreve."]}
        methodNotes={[
          { label: "Método", value: "Apuração, edição, relação direta com imprensa." },
          { label: "Tempo", value: "Mais de uma década ao lado de grandes histórias." },
        ]}
      />

      {/* 04 — PROFUNDIDADE: prova histórica + relações. Módulo inteiro
          sujeito a publicação/aprovação no provider. */}
      {proofModule ? (
        <AutomotiveProofSection
          index="04"
          module={proofModule}
          clients={clients}
          depthPull="Poucas contas. Muita profundidade."
          depthSupport="Grandes companhias não precisam de mais barulho; precisam de alguém que entenda o que está em jogo em cada anúncio. Escala, aqui, é medida pela relevância do que é publicado — não pelo tamanho do time."
          depthItems={[
            "Comunicação corporativa e assessoria de imprensa",
            "Textos escritos por jornalistas, não por templates",
            "Relacionamento direto com editorias especializadas",
          ]}
        />
      ) : null}

      <ThreadSpine />

      {/* 05 — NOVOS CAPÍTULOS: automotivo como base, não como teto. */}
      <NarrativeSection
        index="05"
        label="Novos capítulos"
        width="split"
        lead="O automotivo é onde a MM tem mais repertório comprovado — não é onde a MM termina."
        aside={
          <div>
            <p className="meta mb-4">Continua em</p>
            <div className="space-y-3">
              {[
                { to: "/cases" as const, label: "Cases" },
                { to: "/releases" as const, label: "Releases" },
                { to: "/eventos" as const, label: "Eventos" },
                { to: "/blog" as const, label: "Blog" },
              ].map((link) => (
                <Link
                  key={link.to}
                  to={link.to}
                  className="flex items-baseline justify-between border-t border-rule pt-3 hover:text-muted-foreground"
                >
                  <span className="lede font-normal">{link.label}</span>
                  <span className="meta">→</span>
                </Link>
              ))}
            </div>
          </div>
        }
      >
        <p className="body-text text-muted-foreground">
          O método construído ao lado da cadeia automotiva — apuração,
          edição, relação direta com imprensa — também abre espaço para
          novos territórios: turismo, gastronomia, saúde. Ainda não é um
          portfólio nesses setores; é uma direção em aberto.
        </p>
      </NarrativeSection>

      <ThreadSpine />

      {/* 06 — CONTATO */}
      <NarrativeSection
        index="06"
        label="Contato"
        width="aside"
        lead="Se existe uma história para ser bem contada, começa por uma conversa."
        aside={<ContactLinks className="mt-0" />}
      >
        <p className="body-text text-muted-foreground">
          {siteConfig.legalName}. Atendimento conduzido diretamente pelos
          sócios.
        </p>
      </NarrativeSection>
    </main>
  );
}
