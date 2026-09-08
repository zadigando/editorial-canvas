import { createFileRoute, Link } from "@tanstack/react-router";
import {
  buildHomeStream,
  getBackstageMoments,
  getClients,
  getHistoricalBrands,
  getHomeProofModules,
  getMediaMentions,
  getPeople,
  getSiteMetrics,
} from "@/cms";
import { HeroCover } from "@/components/editorial/HeroCover";
import { CapabilityStrip } from "@/components/editorial/CapabilityStrip";
import { AutomotiveProofSection } from "@/components/editorial/AutomotiveProofSection";
import { NarrativeSection } from "@/components/editorial/NarrativeSection";
import { PeopleHistoryMovement } from "@/components/editorial/PeopleHistoryMovement";
import { EditorialStream } from "@/components/editorial/EditorialStream";
import { LogoMarquee } from "@/components/editorial/LogoMarquee";
import { BackstageReel } from "@/components/editorial/BackstageReel";
import { MetricsStrip } from "@/components/editorial/MetricsStrip";
import { ThreadSpine, ThreadRule } from "@/components/editorial/EditorialThread";
import { ContactLinks } from "@/components/layout/ContactLinks";
import { siteConfig } from "@/config/site";
import { buildHomeSeo } from "@/seo/home";

type PageMeta = ReturnType<typeof import("@/seo/meta").buildPageMeta>["meta"];

export const Route = createFileRoute("/")({
  loader: async () => {
    const [
      stream,
      clients,
      proofModules,
      people,
      mediaMentions,
      historicalBrands,
      backstageMoments,
      siteMetrics,
    ] = await Promise.all([
      buildHomeStream(),
      getClients(),
      getHomeProofModules(),
      getPeople(),
      getMediaMentions(),
      getHistoricalBrands(),
      getBackstageMoments(),
      getSiteMetrics(),
    ]);
    return {
      stream,
      clients,
      proofModules,
      people,
      mediaMentions,
      historicalBrands,
      backstageMoments,
      siteMetrics,
    };
  },
  head: () => {
    const { meta, links } = buildHomeSeo(
      import.meta.env.VITE_PRESENTATION_MODE === "true",
    );
    return {
      // `"script:ld+json"` is a real, documented TanStack Router feature
      // (see @tanstack/react-router/headContentUtils.tsx: it JSON.stringifies
      // and HTML-escapes the value into a safe <script type="application/ld+json">
      // tag) that this pinned version's own `head()` meta typing doesn't
      // model — it types `meta` as plain DOM `MetaHTMLAttributes`, which
      // has no "script:ld+json" member. The cast below only bridges that
      // upstream type gap; every value inside the array is still fully
      // typed by buildHomeSeo and its existing SEO builders.
      meta: meta as unknown as PageMeta,
      links,
    };
  },
  component: Home,
});

function Home() {
  const {
    stream,
    clients,
    proofModules,
    people,
    mediaMentions,
    historicalBrands,
    backstageMoments,
    siteMetrics,
  } = Route.useLoaderData();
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
        lede="Uma agência de comunicação corporativa boutique — sócios que apuram, escrevem e atendem cada história de perto."
        media={{ mode: "art" }}
      />

      {/* FAIXA "O QUE FAZEMOS" — não numerada de propósito (ver
          CapabilityStrip): o que a MM faz precisa aparecer aqui, logo
          após a Capa, não só lá no capítulo 04. */}
      <CapabilityStrip
        id="o-que-fazemos"
        lead="O que a MM faz — muito além da assessoria de imprensa tradicional."
        items={[
          "Assessoria de imprensa",
          "Relações públicas",
          "Comunicação corporativa",
          "Conteúdo",
          "Digital",
          "Eventos",
          "Estratégia",
        ]}
      />

      {/* 02 — EM CIRCULAÇÃO: a prova imediata da Capa. */}
      <section id="stream" className="shell pt-10 pb-8 md:pt-14 md:pb-12">
        <ThreadRule index="02" label="Em circulação" />
        <p className="lede mt-8 max-w-xl">
          Comunicação corporativa em movimento — pautas, histórias e ações
          que estão circulando agora.
        </p>
        <div className="mt-12">
          <EditorialStream items={stream} />
        </div>
      </section>

      {/* PROVA DE CIRCULAÇÃO — reforça "Em circulação" como resultado
          (a imprensa realmente publica), não só como vitrine editorial.
          Ausente por completo sem veículos aprovados (ver LogoMarquee). */}
      <LogoMarquee
        label="Histórias da MM circulam por aqui"
        items={mediaMentions.map((m) => ({ id: m.id, name: m.outletName, logo: m.outletLogo }))}
      />

      <ThreadSpine />

      {/* 03 — A MM POR DENTRO */}
      <PeopleHistoryMovement
        id="quem-somos"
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

      {/* MARCAS HISTÓRICAS — prova de trajetória, não vitrine de clientes
          atuais. Beat deliberadamente não numerado (não é um sétimo
          capítulo) entre "A MM por dentro" e "Profundidade": a posição
          natural para essa prova é logo depois de a MM se apresentar,
          antes de aprofundar num caso específico. Framing explicitamente
          histórico no rótulo — nunca "Nossos clientes" nem qualquer texto
          que implique relação comercial em vigor. Reaproveita o mesmo
          LogoMarquee genérico usado acima para os veículos de imprensa;
          nenhum sistema de trilho novo. Fonte de dados própria e
          desacoplada (`getHistoricalBrands()`/`HistoricalBrand`, não
          `Client`) — `Client` também alimenta a lista "Relações no
          arquivo" do capítulo 04 logo abaixo, então dar logo a um
          `Client` mudaria a renderização desse capítulo, que este passe
          não deve tocar. Ausente por completo sem marcas aprovadas. A
          Iveco é histórica também, mas fica de fora por decisão
          explícita da cliente — simplesmente não existe em
          mockHistoricalBrands. */}
      <LogoMarquee
        label="Marcas que fizeram parte da história da MM"
        items={historicalBrands.map((b) => ({ id: b.id, name: b.name, logo: b.logo }))}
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

      {/* BASTIDORES/AÇÕES — prova ao vivo, registro diferente da prova
          histórica acima. Ausente por completo sem material aprovado. */}
      <BackstageReel label="Bastidores" items={backstageMoments} />

      {/* MM EM NÚMEROS — prova quantificada. Ausente por completo sem
          métricas aprovadas. */}
      <MetricsStrip label="MM em números" items={siteMetrics} />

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
        id="contato"
        index="06"
        label="Contato"
        width="aside"
        lead="Se existe uma história para ser bem contada, começa por uma conversa."
        aside={
          siteConfig.contacts.length > 0 ? (
            <ContactLinks className="mt-0" />
          ) : (
            // Sem canais oficiais ainda, o encerramento comercial não fica
            // vazio nem finge um link para lugar nenhum: uma superfície
            // laranja preenchida — outro dos poucos momentos assim no
            // site — com a própria marca, honesto e nada inventado.
            <div
              aria-hidden
              className="flex min-h-[9rem] flex-col justify-between bg-brand p-6 text-[color:var(--brand-on-accent)] md:min-h-[12rem] md:p-8"
            >
              <span className="font-meta text-[0.8125rem] uppercase tracking-[0.08em]">MM</span>
              <span className="text-[clamp(3rem,6vw,5rem)] font-bold leading-none">06</span>
            </div>
          )
        }
      >
        <p className="body-text text-muted-foreground">
          {siteConfig.legalName}. Atendimento conduzido diretamente pelos
          sócios.
        </p>
      </NarrativeSection>
    </main>
  );
}
