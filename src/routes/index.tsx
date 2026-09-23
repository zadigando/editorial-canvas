import { createFileRoute } from "@tanstack/react-router";
import { getHistoricalBrands, getSiteMetrics } from "@/cms";
import { HeroCover } from "@/components/editorial/HeroCover";
import { CapabilityStrip } from "@/components/editorial/CapabilityStrip";
import { communicationServices } from "@/config/communication-services";
import { HomeCases } from "@/components/editorial/HomeCommercialProof";
import { LogoMarquee, type LogoMarqueeItem } from "@/components/editorial/LogoMarquee";
import { MetricsStrip } from "@/components/editorial/MetricsStrip";
import { MetricsPreview } from "@/components/editorial/MetricsPreview";
import {
  METRIC_PREVIEW_PENDING_LABEL,
  remainingPreviewCategories,
} from "@/components/editorial/metrics-preview";
import { Reveal } from "@/components/editorial/Reveal";
import { SectorIndex } from "@/components/editorial/SectorIndex";
import { servedSectors } from "@/config/served-sectors";
import { ThreadRule, ThreadSpine } from "@/components/editorial/EditorialThread";
import { ContactAddress, ContactLinks, SocialLinks } from "@/components/layout/ContactLinks";
import { siteConfig } from "@/config/site";
import { buildHomeSeo } from "@/seo/home";
import { createNativeMediaResolver } from "@/rendering/editorial-document/resolve-native-media";
import { recoverPublicHome } from "@/public-home/compose";
import { loadPublicHome } from "@/public-home/load";
import type { PublicOrganizationItem } from "@/public-organizations/contracts";

type PageMeta = ReturnType<typeof import("@/seo/meta").buildPageMeta>["meta"];

/**
 * Home Contact microfix (Marcel): substitui o `MessageCircle` genérico do
 * Lucide por um glifo reconhecível do WhatsApp. `lucide-react` não inclui
 * uma marca própria de WhatsApp — em vez de somar uma dependência nova só
 * para um ícone, este é o menor SVG local reutilizável necessário, com o
 * mesmo tratamento monocromático (`currentColor`) já usado pelos outros
 * ícones do site. Único consumidor é o CTA de Contato abaixo — decorativo
 * (`aria-hidden`), já que o texto visível do link já identifica o
 * WhatsApp. Nunca substitui o número/link oficial, que continua vindo de
 * `siteConfig.contacts`.
 */
function WhatsAppIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden className={className}>
      <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.372-.025-.521-.075-.149-.67-1.612-.916-2.207-.242-.579-.487-.5-.67-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347z" />
      <path d="M12.05 2C6.508 2 2 6.477 2 11.978c0 1.982.593 3.827 1.61 5.368L2 22l4.816-1.578A9.96 9.96 0 0012.05 22c5.542 0 10.05-4.477 10.05-9.978C22.1 6.541 17.592 2.064 12.05 2zm0 18.14a8.126 8.126 0 01-4.145-1.13l-.297-.177-3.09.99.99-3.005-.192-.31a8.09 8.09 0 01-1.257-4.35c0-4.482 3.652-8.117 8.155-8.117 2.178 0 4.224.85 5.765 2.394a8.075 8.075 0 012.39 5.75c0 4.482-3.653 8.117-8.157 8.117z" />
    </svg>
  );
}

export const Route = createFileRoute("/")({
  loader: async () => {
    // FECHAMENTO ABAV (Marcel) + client decision (Marta, review round):
    // Home stays deliberately lean — Em circulação/Equipe completa/
    // Bastidores are still out of the composition — but Cases IS back:
    // "O Que Estamos Fazendo Agora" (the current-client list) was
    // replaced by a curated three-Case section (see the component body
    // below), so `publicProof.projection.cases` — already the explicitly
    // curated, server-resolved Home selection (services.cases.public.
    // homeCurated(), bounded to HOME_CASES_LIMIT) — is consumed again.
    // `currentOrganizations` is still needed too, for the "Marcas na
    // trajetória da MM Editorial" logo marquee below, which is untouched.
    // `recoverPublicHome(loadPublicHome)` continues exactly as before: the
    // same Home-only function already deeply covered by
    // tests/editorial-public-home.test.ts. `articles` remains unconsumed
    // here — Em circulação stays out of this composition.
    const [publicProof, historicalBrands, siteMetrics] = await Promise.all([
      recoverPublicHome(loadPublicHome),
      getHistoricalBrands(),
      getSiteMetrics(),
    ]);
    return {
      currentOrganizations: publicProof.projection.currentOrganizations,
      cases: publicProof.projection.cases,
      historicalBrands,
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

/**
 * Client decision (Mauro): the trajectory marquee must communicate the
 * real VOLUME of companies/brands MM Editorial has worked with — current
 * clients must NOT read as visually more important than historical
 * relationships. This supersedes the earlier "pre-deploy polish" decision
 * (Marcel) that gave a curated set of current/main brands a taller
 * `emphasize` treatment here; that decision is now outdated, so this
 * composition no longer sets `emphasize` on any item — current and
 * historical logos render at the same size, through the same
 * `LogoMarqueeItem` shape. The generic `emphasize` capability itself
 * stays on `LogoMarqueeItem`/`LogoMarquee` (see LogoMarquee.tsx) in case
 * a future, different caller needs it — only this Home composition stops
 * using it.
 */
function organizationLogoAsset(item: PublicOrganizationItem) {
  if (!item.logo || !item.servingOrigin) return null;
  const resolved = createNativeMediaResolver(item.servingOrigin)({
    role: "body",
    source: "native",
    mediaId: item.logo.mediaId,
    alt: item.logo.alt,
    caption: [],
    sourceDimensions: item.logo.sourceDimensions,
  });
  if (!resolved) return null;
  return {
    src: resolved.src,
    alt: item.logo.alt,
    width: item.logo.sourceDimensions.width,
    height: item.logo.sourceDimensions.height,
  };
}

function Home() {
  const { currentOrganizations, cases, historicalBrands, siteMetrics } = Route.useLoaderData();

  // Computed INSIDE the component body (not at module scope) on purpose:
  // TanStack Router code-splits `component` into its own chunk, separate
  // from `loader` — a module-level const here would cross that chunk
  // boundary as an imported binding, which defeats the minifier's ability
  // to inline/constant-fold it away in a normal production build (proven
  // empirically: the text leaked into the built client chunk until this
  // was moved here). Declaring and using it in the same scope lets Vite
  // fully dead-code-eliminate every dev/presentation-only branch below
  // from a real production build — verified by grepping .output/public
  // for "Dado em validação" after `npm run build`.
  const showPresentationPreview =
    import.meta.env.DEV ||
    import.meta.env.VITE_PRESENTATION_MODE === "true" ||
    import.meta.env.VITE_STAGING_MODE === "true";

  // FECHAMENTO ABAV — "Marcas na trajetória da MM": clientes atuais
  // primeiro (com link real para `item.path`, só quando existe uma logo
  // nativa resolvível), seguidos pelas marcas históricas — nunca
  // duplicando uma marca que já apareceu como cliente atual (comparação
  // por nome, case-insensitive). Iveco/Toyota/Assobens já têm asset real
  // no array histórico (ver historical-brands.ts) — nenhuma marca aqui é
  // inventada, ver PENDING_CONTENT.md. Nenhum item recebe `emphasize`
  // nesta composição — decisão do cliente (Mauro), ver o comentário logo
  // acima de `organizationLogoAsset`.
  const currentBrandItems: LogoMarqueeItem[] = currentOrganizations.flatMap((item) => {
    const logo = organizationLogoAsset(item);
    return logo
      ? [
          {
            id: item.path,
            name: item.name,
            logo,
            path: item.path,
          },
        ]
      : [];
  });
  const currentBrandNames = new Set(currentOrganizations.map((item) => item.name.toLowerCase()));
  const historicalBrandItems: LogoMarqueeItem[] = historicalBrands
    .filter((brand) => !currentBrandNames.has(brand.name.toLowerCase()))
    .map((brand) => ({
      id: brand.id,
      name: brand.name,
      logo: brand.logo,
      ...(brand.invertLogo ? { invert: brand.invertLogo } : {}),
    }));
  const trajectoryItems = [...currentBrandItems, ...historicalBrandItems];

  const whatsapp = siteConfig.contacts.find((contact) => contact.label === "WhatsApp");

  return (
    <main>
      {/* HERO — fechamento ABAV: copy comercial final de Marcel (headline,
          declaração de apoio e lede), sem numeração de capítulo. Campo de
          mídia: fotografia real fornecida pela cliente (MICROFIX de fotos:
          fotos/topo-home.jpg, "imagem para o box 1, no topo da home"),
          substituindo o placeholder/campo preto liso anterior em TODOS os
          ambientes — não é mais amostra de revisão, é conteúdo real, então
          não fica atrás de showPresentationPreview.
          MICROFIX de polish (Marcel): a moldura preta (bg-black + padding)
          do tratamento anterior é REMOVIDA — a foto ocupa o campo de mídia
          diretamente, sem "tapete" ao redor. Arquitetura da Capa (colunas,
          costura laranja entre texto/mídia) e a foto em si permanecem
          intocadas; a imagem de substituição pedida por Marcel ainda não
          foi fornecida (ver PENDING_CONTENT.md), então fotos/topo-home.jpg
          continua sendo a mesma foto real de antes. */}
      <HeroCover
        kicker="Edição contínua"
        headline="Comunicação que gera visibilidade, reputação e negócios."
        supportingStatement="Transformamos informação, conteúdo e relacionamento em grandes resultados para marcas, empresas e instituições."
        lede="Uma agência completa, com DNA jornalístico, inteligência estratégica e visão de futuro, e com os sócios envolvidos de perto em cada projeto."
        media={
          <img
            src="/fotos/topo-home.jpg"
            alt="Equipe reunida analisando dados e apresentações durante uma reunião de trabalho."
            width={5260}
            height={5774}
            loading="eager"
            decoding="async"
            fetchPriority="high"
            className="h-full w-full object-cover"
          />
        }
      />

      {/* 01 — 30 ANOS DE HISTÓRIA: capítulo institucional, texto-primeiro por
          pedido explícito do cliente (menos overdose visual) — MICROFIX de
          fotos adiciona uma única foto de apoio (fotos/30-anos-de-
          historia.jpg, "foto para entrar em 'O Trabalho da MM' / '30 anos
          de história'"), nunca o antigo placeholder "Trabalho da MM em
          ação" nem a composição densa pré-ABAV. Texto estreita de
          lg:col-span-8 para lg:col-span-6 só para abrir espaço à foto — a
          medida de leitura (`max-w-2xl` no parágrafo) já era mais estreita
          que a coluna inteira, então a leitura não piora. Empilha em
          mobile/tablet (mesmo idioma já usado por 02/Contato: ambos
          md:col-span-6, article-grid os empilha porque cada um já ocupa a
          linha inteira); dois-colunas só a partir de lg. Corrige de
          passagem um "md:col-span-8" pré-existente sobre uma grade de 6
          colunas no tablet (nunca teria efeito visual diferente de
          md:col-span-6 sozinho, mas passa a importar agora que uma segunda
          coluna real entra na mesma linha). */}
      <section id="trinta-anos" className="shell pt-10 pb-8 md:pt-14 md:pb-12">
        <ThreadRule index="01" label="30 anos de história" />
        <div className="mt-8 editorial-grid md:mt-10">
          <Reveal className="col-span-4 md:col-span-6 lg:col-span-6">
            <p className="lede max-w-2xl">
              A MM Editorial nasceu há mais de 30 anos, a partir da experiência de profissionais que
              conhecem de perto o jornalismo e a dinâmica dos meios de comunicação. Ao longo dessa
              trajetória, desenvolveu projetos duradouros para grandes multinacionais, consolidando
              uma atuação pautada por conhecimento, proximidade e resultados. A MM Editorial junta
              essa experiência a uma visão de futuro, ampliando continuamente suas possibilidades de
              atuação e criando novas formas de gerar visibilidade, reputação e valor para seus
              clientes.
            </p>
          </Reveal>
          <Reveal
            delay={80}
            className="col-span-4 mt-8 md:col-span-6 lg:col-span-5 lg:col-start-8 lg:mt-0"
          >
            {/* Balanceamento de polish (Marcel): top alignment com o texto
                já era correto — o desbalanceamento era no FIM das duas
                colunas em desktop largo.
                MICROFIX de altura (foto dominando o texto em telas
                largas/altas) — a tentativa anterior (`lg:aspect-auto
                lg:h-full` direto no elemento de imagem) pedia para o
                PRÓPRIO elemento substituído esticar via porcentagem
                contra uma linha de grid cuja altura ainda está sendo
                calculada: como um elemento de imagem é substituído,
                alguns motores de layout usam a proporção intrínseca do
                arquivo (3543×2362) como estimativa nessa conta, deixando
                a foto influenciar — às vezes dominar — a própria altura
                que deveria só seguir. A troca é estrutural, não
                cosmética: um wrapper comum (não substituído) sem
                `aspect-ratio` nem conteúdo em fluxo normal em `lg:`
                contribui altura ZERO na 1ª passagem de auto-sizing do
                grid — só a coluna de TEXTO decide a altura da linha. Só
                depois, já com a altura da linha resolvida, o wrapper
                estica (`lg:h-full`) e a imagem, agora posicionada em
                `lg:absolute lg:inset-0` (fora do fluxo, sem contribuir
                para o cálculo acima), preenche exatamente essa altura via
                `object-cover`. Abaixo de `lg` (empilhado, sem linha
                compartilhada), nada disso entra em jogo: o wrapper mantém
                `aspect-[8/5]` e a imagem continua em fluxo normal,
                idêntico ao comportamento anterior. */}
            <div className="relative w-full overflow-hidden aspect-[8/5] lg:aspect-auto lg:h-full">
              <img
                src="/fotos/30-anos-de-historia.jpg"
                alt="Palestra em evento profissional, com apresentadora no palco diante do público."
                width={3543}
                height={2362}
                loading="lazy"
                decoding="async"
                className="h-full w-full object-cover lg:absolute lg:inset-0"
              />
            </div>
          </Reveal>
        </div>
      </section>

      {/* MOVIMENTO LARANJA — frentes de comunicação + MM em números, lado
          a lado como um único movimento forte (fechamento ABAV: sem a
          introdução branca "Profundidade" entre eles).
          Lista oficial de 10 serviços (cliente, rodada "Comunicação
          Services"): supera a antiga lista de sete itens (incluindo
          "Projetos especiais", removido). Cada termo agora linka para sua
          seção em /servicos — fonte única em
          config/communication-services.ts, nunca duplicada aqui. */}
      <CapabilityStrip
        id="o-que-fazemos"
        lead="As frentes de comunicação da MM Editorial"
        items={communicationServices.map((service) => ({
          label: service.label,
          to: "/servicos",
          hash: service.id,
        }))}
      />

      {/* MM EM NÚMEROS — prova quantificada. Sem NENHUMA métrica aprovada,
          cede o lugar a uma prévia de intenção completa (MetricsPreview,
          quatro categorias sem valor) em desenvolvimento/apresentação;
          ausente por completo em produção final. Com ao menos uma métrica
          real aprovada (hoje, "30+ anos"), o cenário passa a ser HÍBRIDO:
          a métrica real continua aparecendo normalmente, e em
          desenvolvimento/apresentação os slots de categoria ainda
          pendentes (nunca a que a métrica real já preenche — ver
          remainingPreviewCategories em metrics-preview.ts) aparecem ao
          lado, na MESMA superfície laranja — nunca duas seções
          empilhadas. Métricas reais sempre vencem a prévia. */}
      {siteMetrics.length > 0 ? (
        <MetricsStrip
          label="MM Editorial em números"
          items={siteMetrics}
          extraSlots={
            // Mesma disciplina do restante deste arquivo: a condição em si
            // (showPresentationPreview) é o literal direto que o build de
            // produção consegue dobrar em `false` — nunca uma chamada de
            // função opaca como condição. Uma vez que este ramo fica
            // comprovadamente morto, tudo dentro dele — incluindo a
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
        // rather than calling shouldShowMetricsPreview here: an opaque
        // cross-module call is not something the production minifier folds
        // away, so routing the dead branch through it kept
        // <MetricsPreview>'s JSX (and its "Dado em validação" categories)
        // reachable in a real production build even though it could never
        // render — verified empirically against .output/public.
        // shouldShowMetricsPreview itself stays exported from
        // metrics-preview.ts as the tested, authoritative statement of
        // this decision.
        <MetricsPreview label="MM Editorial em números" />
      ) : null}

      {/* Polish round (Marcel): o vão MM em números → Quem Somos ficava
          grande demais — o próprio ThreadSpine já é o divisor visual da
          transição, então a régua reduz só a ALTURA desta instância (não
          o py de MetricsStrip nem o pt do capítulo seguinte, ambos
          reaproveitados em outras transições do site). Só esta
          transição muda. */}
      <ThreadSpine className="h-8 md:h-10" />

      {/* 02 — QUEM SOMOS: teaser enxuto para /quem-somos, não uma segunda
          página de equipe. Sem PeopleHistoryMovement/PeopleRail aqui —
          fechamento ABAV pede menos overdose de texto/foto duplicada.
          MICROFIX de fotos: foto de apoio (fotos/quem-somos.jpg, "foto
          preliminar para Quem Somos" — o próprio cliente marca como
          provisória). Não altera `/quem-somos` em si, nem restaura
          Método/Tempo/biografias.
          MICROFIX de rebalanceamento (Home polish): a versão anterior
          (texto lg:col-span-7 + respiro na coluna 8 + foto estreita em
          lg:col-span-4) lia como "espalhada demais" — texto contido por
          max-w-xl bem aquém da própria coluna, foto pequena, vão vazio
          grande entre as duas massas. Nova proporção 6+respiro+5 (texto
          lg:col-span-6, respiro na coluna 7, foto lg:col-span-5
          lg:col-start-8): as duas massas ocupam mais largura e se
          aproximam do centro, sem virar uma segunda Capa (referência
          espacial da Capa, não repetição do seu tratamento). Título sobe
          de display-md para display-lg (registro já usado por esta mesma
          seção em /quem-somos — não inventa uma escala nova, nem chega
          perto de display-hero). Medida do parágrafo alarga de max-w-xl
          para max-w-2xl (mesma medida já usada pelo parágrafo do capítulo
          01) para acompanhar a coluna mais larga, sem virar uma linha
          longa demais para leitura. CTA ganha o mesmo tratamento de
          sublinhado no hover/foco já usado pelo CTA de conversão mais
          proeminente do site (`.thread-hover-row-cta`, ver Header.tsx) —
          texto+seta continuam sem preenchimento de fundo (nunca um botão
          SaaS genérico), só com tipo um degrau maior e área de toque
          maior. */}
      <section id="quem-somos-teaser" className="shell pb-8 md:pb-12">
        <ThreadRule index="02" label="Quem Somos" />
        <div className="mt-8 editorial-grid md:mt-10">
          <Reveal className="col-span-4 md:col-span-6 lg:col-span-6">
            <h2 className="display-lg">Uma equipe para cada necessidade</h2>
            {/* Polish round (Marcel): body-text lia pequeno demais aqui —
                text-[1.1875rem] soma-se a body-text (nunca a substitui:
                preserva seu line-height/peso/tracking), um degrau moderado,
                claramente ainda subordinado ao h2 display-lg acima. */}
            <p className="body-text mt-6 max-w-2xl text-[1.1875rem] text-muted-foreground">
              A força da MM Editorial está na experiência e na diversidade de conhecimentos de sua
              equipe. Reunimos especialistas em assessoria de imprensa, relações públicas, redes
              sociais, audiovisual e organização de eventos, capazes de atuar de forma integrada em
              diferentes desafios. O cliente encontra, dentro da MM Editorial, o profissional certo
              para cada necessidade. E o melhor: os sócios acompanham cada projeto de perto.
            </p>
            <a
              href="/quem-somos"
              className="group thread-hover-row-cta mt-8 inline-flex items-baseline gap-2 py-1 font-sans text-base font-bold tracking-[-0.005em] text-foreground transition-colors hover:text-brand-accent"
            >
              Conheça nossa equipe
              <span
                aria-hidden
                className="text-brand transition-transform duration-300 group-hover:translate-x-1"
              >
                →
              </span>
            </a>
          </Reveal>
          <Reveal
            delay={80}
            className="col-span-4 mt-8 md:col-span-6 lg:col-span-5 lg:col-start-8 lg:mt-0"
          >
            <img
              src="/fotos/quem-somos.jpg"
              alt="Equipe reunida em ambiente de trabalho colaborativo."
              width={5373}
              height={3582}
              loading="lazy"
              decoding="async"
              className="aspect-[8/5] w-full object-cover"
            />
          </Reveal>
        </div>
      </section>

      {/* MARCAS NA TRAJETÓRIA DA MM — clientes atuais (com link real)
          seguidos por marcas históricas, uma única prova, sem duplicar uma
          marca que já apareceu como cliente atual. */}
      <LogoMarquee label="Marcas na trajetória da MM Editorial" items={trajectoryItems} />

      {/* SETORES ATENDIDOS — complemento direto das marcas acima: das
          marcas aos mercados. Sem número de capítulo, como as demais faixas
          de prova entre capítulos (frentes, números, marcas) — nenhuma
          renumeração da Home. Lista oficial da cliente (13 setores, ordem
          editorial a partir do território histórico automotivo/transporte)
          em config/served-sectors.ts — conteúdo estático, sem dependência
          de CMS/clientes atuais e sem condição de ambiente: aparece igual
          em desenvolvimento, apresentação e produção. */}
      <SectorIndex
        id="setores"
        label="Setores atendidos"
        heading="Experiência que atravessa mercados"
        support="Da indústria automotiva e do transporte, onde a MM Editorial construiu sua história, a mercados como tecnologia, saúde, turismo e gastronomia."
        sectors={servedSectors}
      />

      {/* 03 — CASES SELECIONADOS: client decision (Marta, review round)
          replaces "O Que Estamos Fazendo Agora" (the current-client list)
          — that list visually emphasized how small the public
          current-client roster is, the opposite of the intended proof
          point. A curated set of exactly HOME_CASES_LIMIT (3) Cases now
          takes this chapter instead, selected/ordered through the
          existing Admin Home Case curation feature (HomeCaseCurationPanel
          in admin.cases.tsx) — never latest/first-N/hardcoded Cases. Same
          position as the section it replaces: after Quem Somos/
          trajetória, immediately before Novos capítulos. Renders nothing
          when no Cases are currently curated (HomeCases' own guard) —
          no fallback content is invented. */}
      <HomeCases items={cases} index="03" label="Cases selecionados" />

      {/* 04 — NOVOS CAPÍTULOS: campo terracota — rodada de feedback ABAV
          (Marta pediu para combinar terracota com o laranja/preto oficiais;
          ver styles.css). Não usa ThreadRule (desenhada para fundo claro);
          segue o mesmo padrão de rótulo próprio já usado por seções de
          campo de cor sólida (CapabilityStrip/MetricsStrip), reaproveitando
          .chapter-marker/.chapter-number só com a cor trocada para
          --brand-on-terracotta. Fechamento ABAV: só renumerado de 05 para
          04; conteúdo aprovado preservado sem reescrita. MICROFIX de
          fotos: o antigo placeholder condicionado a showPresentationPreview
          é SUBSTITUÍDO (não somado) pela foto real fornecida pela cliente
          (fotos/novos-capitulos.jpg, "esta foto para a seção Novos
          Capítulos") — mesma posição/tamanho/estrutura visual de antes,
          agora sempre visível em qualquer ambiente, porque é conteúdo real,
          não mais uma amostra de revisão. Rodada de conteúdo (Marta):
          COPY-ONLY — os quatro parágrafos abaixo são o texto exato
          fornecido pela cliente (P1 mais completo, P2 expandido com
          "ampliando nosso campo de atuação sem abrir mão da
          credibilidade...", P3 expandido com os 18 anos de experiência de
          Marcel, e um P4 novo); CTA "Saiba mais em Quem Somos" → /quem-somos
          reaproveita `.thread-hover-row` (mesmo mecanismo de sublinhado no
          hover/foco de "Ver todos os cases"/CTAs editoriais do site — nunca
          um botão preenchido), só com a cor de texto trocada para
          --brand-on-terracotta para continuar legível neste fundo, igual
          ao resto do capítulo. Posição/fundo/imagem/numeração/grid/
          tipografia/estrutura responsiva do capítulo permanecem
          intocados. */}
      <section id="novos-capitulos" className="bg-terracotta py-16 md:py-24">
        <div className="shell">
          <Reveal>
            <div className="flex items-baseline gap-3">
              <span className="chapter-marker chapter-number shrink-0 text-[color:var(--brand-on-terracotta)]">
                04
              </span>
              <span className="chapter-marker text-[color:var(--brand-on-terracotta)] opacity-80">
                Novos capítulos
              </span>
            </div>
          </Reveal>
          <div className="mt-8 editorial-grid md:mt-10">
            <Reveal delay={40} className="col-span-4 md:col-span-6 lg:col-span-6">
              <p className="display-md text-[color:var(--brand-on-terracotta)]">
                A experiência construída em mais de 30 anos também abre espaço para novos mercados e
                possibilidades de atuação.
              </p>
              <p className="body-text mt-6 max-w-lg text-[color:var(--brand-on-terracotta)] opacity-85">
                Turismo, hospitalidade, gastronomia e outros segmentos fazem parte dessa nova etapa
                da MM Editorial, ampliando nosso campo de atuação sem abrir mão da credibilidade e
                do conhecimento acumulados ao longo de nossa história.
              </p>
              <p className="body-text mt-4 max-w-lg text-[color:var(--brand-on-terracotta)] opacity-85">
                Essa expansão encontra um diferencial na trajetória de Marcel Vincenti, jornalista
                premiado especializado em turismo e viagens, com 18 anos de experiência na cobertura
                do setor para grandes veículos de comunicação.
              </p>
              <p className="body-text mt-4 max-w-lg text-[color:var(--brand-on-terracotta)] opacity-85">
                Sua vivência como jornalista de viagens e conhecimento do mercado ampliam a
                capacidade da MM de transformar histórias, destinos, marcas e experiências em
                conteúdo relevante, relacionamento com a imprensa e oportunidades de visibilidade e
                reputação.
              </p>
              <a
                href="/quem-somos"
                className="thread-hover-row mt-8 inline-flex gap-2 pb-1 text-sm font-semibold text-[color:var(--brand-on-terracotta)]"
              >
                Saiba mais em Quem Somos <span aria-hidden>→</span>
              </a>
            </Reveal>
            <Reveal
              delay={100}
              className="col-span-4 mt-8 md:col-span-6 md:mt-0 lg:col-span-5 lg:col-start-8"
            >
              <img
                src="/fotos/novos-capitulos.jpg"
                alt="Pessoa em trilha nevada de montanha, ao lado de uma placa de sinalização."
                width={4032}
                height={1908}
                loading="lazy"
                decoding="async"
                className="aspect-[8/5] w-full object-cover"
              />
            </Reveal>
          </div>
        </div>
      </section>

      {/* 05 — CONTATO — fechamento comercial, materialmente mais limpo:
          sem foto (fechamento ABAV pediu redução de clutter visual); o
          endereço/social completos continuam aqui porque o Footer NÃO os
          reproduz hoje (só nome legal/CNPJ/navegação/copyright) — removê-
          los sem outro lugar para existir apagaria informação real, não
          reduziria duplicação. WhatsApp: MICROFIX de fotos + contatos
          preencheu o contato oficial "WhatsApp" (ver config/site.ts) — o
          CTA agora renderiza de verdade, com o mesmo mecanismo condicional
          de antes (só aparece com um contato oficial configurado, nunca um
          número inventado/placeholder/href="#"), sem nenhuma mudança de
          código nesta seção. */}
      <section id="contato" className="shell pt-10 pb-8 md:pt-14 md:pb-12">
        <ThreadRule index="05" label="Contato" />
        <div className="mt-8 editorial-grid md:mt-10">
          <Reveal className="col-span-4 md:col-span-6 lg:col-span-6">
            <p className="lede max-w-xl">O próximo grande projeto da sua marca começa aqui.</p>
            <p className="body-text mt-6 max-w-lg text-lg font-semibold md:text-xl">
              Fale com a MM Editorial.
            </p>
            <p className="body-text mt-2 max-w-lg text-muted-foreground">
              Nossa equipe está pronta para entender seus objetivos e trabalhar para alcançá-los.
            </p>
            {whatsapp ? (
              <a
                href={whatsapp.href}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-8 inline-flex items-center gap-3 border border-foreground px-6 py-3 text-sm font-semibold transition-colors hover:bg-foreground hover:text-background"
              >
                <WhatsAppIcon className="size-5" />
                {whatsapp.label}
              </a>
            ) : null}
          </Reveal>
          <div className="col-span-4 mt-8 min-w-0 md:col-span-6 md:mt-0 lg:col-span-5 lg:col-start-8">
            <ContactLinks />
            <ContactAddress className="body-text mt-4 not-italic" />
            <SocialLinks
              className="mt-5 flex flex-wrap gap-x-5 gap-y-2"
              items={siteConfig.socials.filter((social) => social.label === "Instagram")}
            />
          </div>
        </div>
      </section>
    </main>
  );
}
