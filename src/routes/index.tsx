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
import {
  METRIC_PREVIEW_PENDING_LABEL,
  remainingPreviewCategories,
} from "@/components/editorial/metrics-preview";
import { Reveal } from "@/components/editorial/Reveal";
import { ThreadSpine, ThreadRule } from "@/components/editorial/EditorialThread";
import { ContactAddress, ContactLinks, SocialLinks } from "@/components/layout/ContactLinks";
import { siteConfig } from "@/config/site";
import { buildHomeSeo } from "@/seo/home";
import { recoverPublicHome } from "@/public-home/compose";
import { loadPublicHome } from "@/public-home/load";

type PageMeta = ReturnType<typeof import("@/seo/meta").buildPageMeta>["meta"];

export const Route = createFileRoute("/")({
  loader: async () => {
    // "Em circulação" now renders persisted, published Articles only — no
    // dev/presentation fixture supplementation (see the comment in
    // public-home/compose.ts, where the old merge layer used to live). A
    // known presentation fixture (ZF/Foton, src/cms/mock/presentation-
    // posts.ts) is never treated as authorization to appear here.
    const [publicProof, people, mediaMentions, historicalBrands, backstageMoments, siteMetrics] =
      await Promise.all([
        recoverPublicHome(loadPublicHome),
        getPeople(),
        getMediaMentions(),
        getHistoricalBrands(),
        getBackstageMoments(),
        getSiteMetrics(),
      ]);
    return {
      stream: publicProof.projection.articles,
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
    import.meta.env.DEV ||
    import.meta.env.VITE_PRESENTATION_MODE === "true" ||
    import.meta.env.VITE_STAGING_MODE === "true";

  return (
    <main>
      {/* ABERTURA — rodada de feedback ABAV. Frase principal de Marcel
          (headline) vence a preservação do antigo conceito Redação/Agência;
          a frase de Marta acompanha como declaração de marca secundária,
          nunca a substituindo. Sem numeração de capítulo (o próprio
          cliente confirma que a Abertura não precisa continuar sendo
          "01"). Campo de mídia: um placeholder editorial em revisão/
          apresentação; em produção final, sem foto real ainda, um campo
          preto liso — nunca o texto de instrução do placeholder vazando
          para produção. */}
      <HeroCover
        kicker="Edição contínua"
        headline="Comunicação que gera visibilidade, reputação e negócios."
        supportingStatement="Comunicação que transforma informação em reputação."
        lede="Uma agência completa de comunicação, DNA jornalístico, inteligência de comunicação e visão de marca, com os sócios acompanhando cada projeto de perto."
        media={
          showPresentationPreview ? (
            <div className="h-full w-full bg-black p-2 md:p-3">
              <EditorialImagePlaceholder
                aspect="fill"
                tone="terracotta"
                label="Entrevista, coletiva ou cobertura de evento"
                className="h-full"
              />
            </div>
          ) : (
            <div aria-hidden className="h-full w-full bg-black" />
          )
        }
      />

      {/* 01 — O TRABALHO DA MM: o que a MM está fazendo de fato — mais
          amplo que "apenas releases". HomeCurrentOrganizations/HomeCases
          entram como subseções (sem index próprio — ver o comentário em
          HomeCommercialProof.tsx), não mais como capítulos "04"/"05"
          conflitantes. */}
      <section id="trabalho-da-mm" className="shell pt-10 pb-8 md:pt-14 md:pb-12">
        <ThreadRule index="01" label="O trabalho da MM" />
        <div className="mt-8 editorial-grid md:mt-10">
          <Reveal className="col-span-4 md:col-span-6 lg:col-span-6">
            <p className="lede max-w-xl">
              Projetos e ações que colocam nossa comunicação em prática todos os dias.
            </p>
          </Reveal>
          {showPresentationPreview ? (
            <Reveal
              delay={80}
              className="col-span-4 mt-8 md:col-span-6 md:mt-0 lg:col-span-5 lg:col-start-8"
            >
              <EditorialImagePlaceholder
                aspect="landscape"
                tone="terracotta"
                label="Trabalho da MM em ação"
              />
            </Reveal>
          ) : null}
        </div>
      </section>

      <HomeCurrentOrganizations items={currentOrganizations} />
      <HomeCases items={cases} />

      {/* 02 — EM CIRCULAÇÃO. Placeholder de revisão adicionado na correção
          pós-ABAV: Marcel pediu explicitamente "fotos de matérias,
          entrevistas, eventos ou ações de clientes... vale mostrar
          variedade de formatos" para este capítulo — a primeira
          implementação cobriu Abertura/01/03/04/05/06 e deixou 02 de fora.
          Mesma composição de 01/04 (legenda + placeholder lado a lado no
          editorial-grid, acima do stream): o slot integra à introdução do
          capítulo, não ao próprio EditorialStream — a semântica de stream
          persistido (items={stream}) segue inalterada. */}
      <section id="stream" className="shell pt-10 pb-8 md:pt-14 md:pb-12">
        <ThreadRule index="02" label="Em circulação" />
        <div className="mt-8 editorial-grid md:mt-10">
          <Reveal className="col-span-4 md:col-span-6 lg:col-span-6">
            <p className="lede max-w-xl">
              Conteúdo, notícias e projetos que estão ganhando espaço na mídia e nos diferentes
              canais de comunicação.
            </p>
          </Reveal>
          {showPresentationPreview ? (
            <Reveal
              delay={80}
              className="col-span-4 mt-8 md:col-span-6 md:mt-0 lg:col-span-5 lg:col-start-8"
            >
              <EditorialImagePlaceholder
                aspect="landscape"
                tone="terracotta"
                label="Mídia, entrevista, evento ou ação de cliente"
              />
            </Reveal>
          ) : null}
        </div>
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
        id="a-mm-por-dentro"
        index="03"
        label="A MM por dentro"
        people={people}
        originStatement="Há mais de 30 anos, a MM transforma conhecimento, estratégia e conteúdo em comunicação para empresas, marcas e instituições."
        originContinuation="Entendemos o negócio, construímos a estratégia e colocamos a comunicação para trabalhar."
        proximityLines={[
          "Os sócios acompanham de perto.",
          "O rigor editorial orienta cada entrega.",
        ]}
        methodNotes={[
          {
            label: "Método",
            value: "Entendimento do negócio, estratégia e execução de comunicação.",
          },
          { label: "Tempo", value: "Mais de 30 anos de experiência em comunicação corporativa." },
        ]}
        cta={{ label: "Conheça a MM", to: "/quem-somos" }}
        placeholder={
          showPresentationPreview ? (
            <EditorialImagePlaceholder
              label="Equipe, reunião, atendimento ou bastidor"
              note="Imagem em curadoria"
            />
          ) : undefined
        }
      />

      {/* MARCAS NA TRAJETÓRIA — depois de "A MM por dentro". Rótulo
          deliberadamente não diz "clientes atuais" nem enquadra as marcas
          como ex-clientes: algumas podem também ser clientes atuais, e
          essa verdade vem só das Organizations persistentes
          (HomeCurrentOrganizations, capítulo 01), nunca deste trilho.
          Mantém fonte própria e exclusão da Iveco. */}
      <LogoMarquee
        label="Marcas na trajetória da MM"
        items={historicalBrands.map((b) => ({ id: b.id, name: b.name, logo: b.logo }))}
      />

      {/* 04 — PROFUNDIDADE: as nove frentes de comunicação da MM, sem
          recolher de volta para quatro blocos amplos. */}
      <section id="profundidade" className="shell pt-10 pb-8 md:pt-14 md:pb-12">
        <ThreadRule index="04" label="Profundidade" />
        <div className="mt-8 editorial-grid md:mt-10">
          <Reveal className="col-span-4 md:col-span-6 lg:col-span-6">
            <p className="lede max-w-xl">
              Da estratégia à execução, diferentes frentes de comunicação trabalhando para o mesmo
              objetivo.
            </p>
          </Reveal>
          {showPresentationPreview ? (
            <Reveal
              delay={80}
              className="col-span-4 mt-8 md:col-span-6 md:mt-0 lg:col-span-5 lg:col-start-8"
            >
              <EditorialImagePlaceholder
                aspect="landscape"
                tone="terracotta"
                label="Grande operação, Fenatran, coletiva ou evento"
              />
            </Reveal>
          ) : null}
        </div>
      </section>

      <CapabilityStrip
        id="o-que-fazemos"
        lead="As frentes de comunicação da MM"
        items={[
          "Assessoria de imprensa",
          "Relações públicas",
          "Comunicação corporativa",
          "Comunicação institucional",
          "Conteúdo",
          "Redes sociais",
          "Eventos",
          "Audiovisual",
          "Projetos especiais",
        ]}
      />

      {/* BASTIDORES/AÇÕES — ausente por completo sem material aprovado. */}
      <BackstageReel label="Bastidores" items={backstageMoments} />

      {/* MM EM NÚMEROS — prova quantificada. Sem NENHUMA métrica aprovada,
          cede o lugar a uma prévia de intenção completa (MetricsPreview,
          quatro categorias sem valor) em desenvolvimento/apresentação;
          ausente por completo em produção final. Com ao menos uma métrica
          real aprovada (hoje, "30+ anos"), o cenário passa a ser HÍBRIDO —
          rodada de feedback ABAV: a métrica real continua aparecendo
          normalmente, e em desenvolvimento/apresentação os slots de
          categoria ainda pendentes (nunca a que a métrica real já
          preenche — ver remainingPreviewCategories em metrics-preview.ts)
          aparecem ao lado, na MESMA superfície laranja — nunca duas seções
          empilhadas. Métricas reais sempre vencem a prévia. */}
      {siteMetrics.length > 0 ? (
        <MetricsStrip
          label="MM em números"
          items={siteMetrics}
          extraSlots={
            // Mesma disciplina do restante deste arquivo: a condição em si
            // (showPresentationPreview) é o literal direto que o build de
            // produção consegue dobrar em `false` — nunca uma chamada de
            // função opaca como condição (ver o comentário histórico na
            // branch de prévia total, logo abaixo). Uma vez que este ramo
            // fica comprovadamente morto, tudo dentro dele — incluindo a
            // chamada a remainingPreviewCategories e as strings de "Dado em
            // validação"/categoria — é eliminado junto, exatamente como já
            // acontece com <MetricsPreview> abaixo. MetricsStrip.tsx em si
            // nunca importa nada de metrics-preview.ts (ver seu comentário)
            // — só este branch, já comprovadamente morto em produção, o faz.
            showPresentationPreview
              ? remainingPreviewCategories(siteMetrics).map((category) => ({
                  id: category,
                  content: (
                    <>
                      <p className="display-md text-[color:var(--brand-on-accent)] opacity-80">
                        {METRIC_PREVIEW_PENDING_LABEL}
                      </p>
                      <p className="mt-3 font-meta text-sm uppercase tracking-[0.08em] text-[color:var(--brand-on-accent)] opacity-80">
                        {category}
                      </p>
                    </>
                  ),
                }))
              : []
          }
        />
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
        // way the placeholder gates above are. shouldShowMetricsPreview
        // itself stays exported from metrics-preview.ts as the tested,
        // authoritative statement of this decision.
        <MetricsPreview label="MM em números" />
      ) : null}

      {/* 05 — NOVOS CAPÍTULOS: campo terracota — rodada de feedback ABAV
          (Marta pediu para combinar terracota com o laranja/preto oficiais;
          ver styles.css). Não usa ThreadRule (desenhada para fundo claro);
          segue o mesmo padrão de rótulo próprio já usado por seções de
          campo de cor sólida (CapabilityStrip/MetricsStrip), reaproveitando
          .chapter-marker/.chapter-number só com a cor trocada para
          --brand-on-terracotta. O placeholder aqui usa tone="brand"
          (laranja) de propósito: um acento terracota sobre um fundo já
          terracota desapareceria — o laranja garante contraste visível
          contra o próprio campo terracota. */}
      <section id="novos-capitulos" className="bg-terracotta py-16 md:py-24">
        <div className="shell">
          <Reveal>
            <div className="flex items-baseline gap-3">
              <span className="chapter-marker chapter-number shrink-0 text-[color:var(--brand-on-terracotta)]">
                05
              </span>
              <span className="chapter-marker text-[color:var(--brand-on-terracotta)] opacity-80">
                Novos capítulos
              </span>
            </div>
          </Reveal>
          <div className="mt-8 editorial-grid md:mt-10">
            <Reveal delay={40} className="col-span-4 md:col-span-6 lg:col-span-6">
              <p className="display-md text-[color:var(--brand-on-terracotta)]">
                A experiência que construímos em mais de 30 anos também abre espaço para novos
                mercados.
              </p>
              <p className="body-text mt-6 max-w-lg text-[color:var(--brand-on-terracotta)] opacity-85">
                Turismo, hospitalidade, gastronomia e outros segmentos fazem parte dessa nova etapa
                da MM.
              </p>
              <p className="body-text mt-4 max-w-lg text-[color:var(--brand-on-terracotta)] opacity-85">
                Essa nova frente também dialoga com a experiência de Marcel Vincenti em jornalismo
                de turismo e viagem.
              </p>
            </Reveal>
            {showPresentationPreview ? (
              <Reveal
                delay={100}
                className="col-span-4 mt-8 md:col-span-6 md:mt-0 lg:col-span-5 lg:col-start-8"
              >
                <EditorialImagePlaceholder
                  aspect="landscape"
                  tone="brand"
                  label="Turismo, hospitalidade ou experiência editorial"
                />
              </Reveal>
            ) : null}
          </div>
        </div>
      </section>

      {/* 06 — CONTATO — fechamento comercial. */}
      <NarrativeSection
        id="contato"
        index="06"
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
        <p className="lede mt-6 text-muted-foreground">
          Vamos conversar sobre o próximo projeto da sua empresa, marca ou instituição.
        </p>
        {showPresentationPreview ? (
          <div className="mt-8 max-w-xs">
            <EditorialImagePlaceholder
              aspect="square"
              tone="terracotta"
              label="Conversa em contexto profissional"
            />
          </div>
        ) : null}
        <p className="body-text mt-8 text-muted-foreground">
          {siteConfig.legalName}. Atendimento acompanhado de perto pelos sócios.
        </p>
      </NarrativeSection>
    </main>
  );
}
