import { createFileRoute } from "@tanstack/react-router";
import {
  getBackstageMoments,
  getHistoricalBrands,
  getMediaMentions,
  getPeople,
  getSiteMetrics,
} from "@/cms";
import { HeroCover } from "@/components/editorial/HeroCover";
import { CapabilityStrip } from "@/components/editorial/CapabilityStrip";
import { HomeCases, HomeCurrentOrganizations } from "@/components/editorial/HomeCommercialProof";
import { NarrativeSection } from "@/components/editorial/NarrativeSection";
import { PeopleHistoryMovement } from "@/components/editorial/PeopleHistoryMovement";
import { EditorialImagePlaceholder } from "@/components/editorial/EditorialImagePlaceholder";
import { EditorialStream } from "@/components/editorial/EditorialStream";
import { LogoMarquee } from "@/components/editorial/LogoMarquee";
import { BackstageReel } from "@/components/editorial/BackstageReel";
import { MetricsStrip } from "@/components/editorial/MetricsStrip";
import { MetricsPreview } from "@/components/editorial/MetricsPreview";
import { ThreadSpine, ThreadRule } from "@/components/editorial/EditorialThread";
import { ContactAddress, ContactLinks, SocialLinks } from "@/components/layout/ContactLinks";
import { siteConfig } from "@/config/site";
import { buildHomeSeo } from "@/seo/home";
import {
  mergeHomeEditorialStream,
  recoverPublicHome,
  type FixtureMode,
} from "@/public-home/compose";
import { loadPublicHome } from "@/public-home/load";

type PageMeta = ReturnType<typeof import("@/seo/meta").buildPageMeta>["meta"];

export const Route = createFileRoute("/")({
  loader: async () => {
    const presentation = import.meta.env.VITE_PRESENTATION_MODE === "true";
    const fixtureMode: FixtureMode = import.meta.env.DEV
      ? "development"
      : presentation
        ? "presentation"
        : "none";
    const [
      publicProof,
      fixtureStream,
      people,
      mediaMentions,
      historicalBrands,
      backstageMoments,
      siteMetrics,
    ] = await Promise.all([
      recoverPublicHome(loadPublicHome),
      fixtureMode === "none"
        ? []
        : import("@/cms/home-stream").then(({ buildHomeStream }) => buildHomeStream()),
      getPeople(),
      getMediaMentions(),
      getHistoricalBrands(),
      getBackstageMoments(),
      getSiteMetrics(),
    ]);
    const stream = mergeHomeEditorialStream(
      publicProof.projection.articles,
      publicProof.available ? fixtureStream : [],
      fixtureMode,
    );
    return {
      stream,
      currentOrganizations: publicProof.projection.currentOrganizations,
      cases: publicProof.projection.cases,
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
      import.meta.env.VITE_STAGING_MODE === "true",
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
    currentOrganizations,
    cases,
    people,
    mediaMentions,
    historicalBrands,
    backstageMoments,
    siteMetrics,
  } = Route.useLoaderData();

  // Computed INSIDE the component body (not at module scope) on purpose:
  // TanStack Router code-splits `component` into its own chunk, separate
  // from `loader` — a module-level const here would cross that chunk
  // boundary as an imported binding, which defeats the minifier's ability
  // to inline/constant-fold it away in a normal production build (proven
  // empirically: the text leaked into the built client chunk until this
  // was moved here). Declaring and using it in the same scope lets Vite
  // fully dead-code-eliminate every dev/presentation-only branch below
  // from a real production build — verified by grepping .output/public
  // for "Imagem da equipe"/"Dado em validação" after `npm run build`.
  const showPresentationPreview =
    import.meta.env.DEV || import.meta.env.VITE_PRESENTATION_MODE === "true";

  return (
    <main>
      {/* 01 — CAPA */}
      <HeroCover
        index="01"
        kicker="Edição contínua"
        primary="Redação"
        bridge="antes de"
        secondary="Agência"
        lede="Uma agência completa de comunicação, DNA jornalístico, inteligência de comunicação e visão de marca, com os sócios acompanhando cada projeto de perto."
        media={{ mode: "art" }}
      />

      {/* FAIXA "O QUE FAZEMOS" — não numerada de propósito (ver
          CapabilityStrip): o que a MM faz precisa aparecer aqui, logo
          após a Capa. */}
      <CapabilityStrip
        id="o-que-fazemos"
        lead="O que a MM faz, da estratégia de marca à execução no dia a dia."
        items={[
          "Estratégia, reputação e comunicação corporativa",
          "Imprensa, relações públicas e Media Training",
          "Conteúdo, digital e audiovisual",
          "Eventos e projetos de marca",
        ]}
      />

      {/* 02 — EM CIRCULAÇÃO: a prova imediata da Capa. */}
      <section id="stream" className="shell pt-10 pb-8 md:pt-14 md:pb-12">
        <ThreadRule index="02" label="Em circulação" />
        <p className="lede mt-8 max-w-xl">
          Comunicação corporativa em movimento: pautas, histórias e ações que estão circulando
          agora.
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

      {/* 03 — QUEM SOMOS */}
      <PeopleHistoryMovement
        id="quem-somos"
        index="03"
        label="Quem somos"
        people={people}
        originStatement="A MM Editorial nasceu da prática jornalística aplicada ao ambiente corporativo."
        originContinuation="Jornalismo, estratégia e visão de marca a serviço de cada cliente."
        proximityLines={[
          "Os sócios acompanham de perto.",
          "O rigor editorial orienta cada entrega.",
        ]}
        methodNotes={[
          { label: "Método", value: "Apuração, edição, relação direta com imprensa." },
          { label: "Tempo", value: "Décadas de experiência em comunicação corporativa." },
        ]}
        cta={{ label: "Conheça a MM", to: "/quem-somos" }}
        placeholder={
          showPresentationPreview ? (
            <EditorialImagePlaceholder label="Imagem da equipe" note="Imagem em curadoria" />
          ) : undefined
        }
      />

      <HomeCurrentOrganizations items={currentOrganizations} />

      {/* MARCAS NA TRAJETÓRIA — depois de Quem somos. Rótulo deliberadamente
          não diz "clientes atuais" nem enquadra as marcas como ex-clientes:
          algumas podem também ser clientes atuais, e essa verdade vem só das
          Organizations persistentes (HomeCurrentOrganizations acima), nunca
          deste trilho. Mantém fonte própria e exclusão da Iveco. */}
      <LogoMarquee
        label="Marcas na trajetória da MM"
        items={historicalBrands.map((b) => ({ id: b.id, name: b.name, logo: b.logo }))}
      />

      {/* CASES SELECIONADOS — somente heads públicos persistentes. */}
      <HomeCases items={cases} />

      {/* BASTIDORES/AÇÕES — ausente sem material aprovado. */}
      <BackstageReel label="Bastidores" items={backstageMoments} />

      {/* MM EM NÚMEROS — prova quantificada. Sem métricas aprovadas, cede o
          lugar a uma prévia de intenção (categorias, sem valor) em
          desenvolvimento/apresentação; ausente por completo em produção
          final, exatamente como antes. Métricas reais sempre vencem a
          prévia (ver shouldShowMetricsPreview). */}
      {siteMetrics.length > 0 ? (
        <MetricsStrip label="MM em números" items={siteMetrics} />
      ) : showPresentationPreview ? (
        // Written as the same direct boolean this file already computes
        // (equivalent to shouldShowMetricsPreview(siteMetrics.length,
        // showPresentationPreview), which this exact branch already makes
        // true) rather than calling that imported function here: an
        // opaque cross-module call is not something the production
        // minifier folds away, so routing the dead branch through it kept
        // <MetricsPreview>'s JSX (and its "Dado em validação" categories)
        // reachable in a real production build even though it could never
        // render — verified empirically against .output/public, the same
        // way the placeholder gate above was. shouldShowMetricsPreview
        // itself stays exported from metrics-preview.ts as the tested,
        // authoritative statement of this decision.
        <MetricsPreview label="MM em números" />
      ) : null}

      {/* CONTATO — fechamento comercial, sem numeração de capítulo. */}
      <NarrativeSection
        id="contato"
        label="Contato"
        className="md:pb-8"
        width={siteConfig.contacts.length > 0 ? "aside" : "wide"}
        lead="Se existe uma história para ser bem contada, começa por uma conversa."
        aside={
          <div className="min-w-0">
            <ContactLinks />
            <ContactAddress className="body-text mt-6 not-italic" />
            <SocialLinks className="mt-6 flex flex-wrap gap-x-5 gap-y-2" />
          </div>
        }
      >
        <p className="body-text text-muted-foreground">
          {siteConfig.legalName}. Atendimento acompanhado de perto pelos sócios.
        </p>
      </NarrativeSection>
    </main>
  );
}
