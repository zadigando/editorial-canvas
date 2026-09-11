import { createFileRoute, Link } from "@tanstack/react-router";
import { getPeople } from "@/cms";
import { NarrativeSection } from "@/components/editorial/NarrativeSection";
import { Reveal } from "@/components/editorial/Reveal";
import { SampleTag } from "@/components/editorial/SampleNotice";
import { EditorialImagePlaceholder } from "@/components/editorial/EditorialImagePlaceholder";
import { contactCta, hashLinkProps } from "@/config/site";
import { buildPageMeta } from "@/seo/meta";
import { organizationJsonLd } from "@/seo/structured-data";
import { cn } from "@/lib/utils";

const TITLE = "Quem somos — MM Editorial";
const DESCRIPTION =
  "MM Editorial: jornalismo aplicado à comunicação corporativa. Estratégia, imprensa e marca, com os sócios acompanhando cada projeto de perto.";

type PageMeta = ReturnType<typeof buildPageMeta>["meta"];

export const Route = createFileRoute("/quem-somos")({
  loader: async () => ({ people: await getPeople() }),
  head: () => {
    const page = buildPageMeta({
      title: TITLE,
      description: DESCRIPTION,
      indexability: "PUBLIC_INDEXABLE",
      canonicalPath: "/quem-somos",
      staging: import.meta.env.VITE_STAGING_MODE === "true",
    });
    return {
      // See src/routes/index.tsx's identical cast: "script:ld+json" is a
      // real, documented TanStack Router head() feature this pinned
      // version's own meta typing doesn't model.
      meta: [
        ...page.meta,
        { name: "twitter:title", content: TITLE },
        { name: "twitter:description", content: DESCRIPTION },
        { "script:ld+json": organizationJsonLd() },
      ] as unknown as PageMeta,
      links: page.links,
    };
  },
  component: QuemSomosPage,
});

/**
 * /quem-somos — o destino institucional mais profundo que a Home só
 * introduz. Reaproveita os mesmos blocos editoriais do resto da
 * publicação (NarrativeSection, Reveal, EditorialImagePlaceholder) em
 * vez de um template genérico de "About Us": mesma tipografia, mesma
 * régua, mesmo ritmo de capítulo — agora com um ritmo alternado de
 * imagem documental por capítulo (ver FramedImage abaixo), um momento
 * dedicado de pessoas depois da narrativa, e um fechamento comercial
 * real antes do rodapé.
 *
 * Escopo de conteúdo deliberadamente contido (inalterado desta evolução):
 * origem jornalística, como a MM pensa comunicação, como trabalha
 * (proximidade dos sócios), repertório que atravessa setores (automotivo
 * como bagagem, não teto, com turismo entrando por repertório/
 * especialização editorial — nunca como aba ou seção "Novos Mercados") e
 * trajetória — sem cronologia inventada, sem métrica, sem nome de
 * cliente. A seção de repertório cita Marcel Vincenti nominalmente pelo
 * jornalismo de viagens (fato verificado, fornecido pelo produto), mas
 * isso não cria um Person/cadastro de equipe.
 *
 * DUAS FAMÍLIAS DE IMAGEM DISTINTAS, MAS AMBAS VISUAIS DE REVISÃO —
 * NENHUMA DAS DUAS VAI PARA PRODUÇÃO FINAL SEM CONTEÚDO REAL:
 * - `FramedImage` (dentro dos capítulos 01-05): documental/editorial —
 *   bastidores, reunião, arquivo, campo — nunca um retrato de pessoa.
 *   Nenhuma fonte real foi aprovada ainda, então isto é sempre um
 *   placeholder de revisão, condicionado a `showReviewVisuals` (dev/
 *   apresentação/staging) tal como os retratos de pessoa abaixo. Em
 *   produção final, sem review visuals e sem imagem real aprovada, o
 *   capítulo cai para `width="wide"` só-texto — nunca uma composição de
 *   aside vazia. Nenhuma legenda/data/local/evento é inventada — o
 *   `note` é sempre o mesmo aviso de pendência, não uma legenda real.
 * - A seção "Quem está por trás da MM" (depois do capítulo 05): retratos
 *   de pessoa. Existe apenas quando `people.length > 0 || showReviewVisuals`
 *   — os três placeholders nomeados (Marta/Mauro/Marcel Vincenti) existem
 *   só para revisão/staging/apresentação, nunca em produção final sem
 *   cadastro real aprovado; sem pessoas reais e sem review visuals, a
 *   seção inteira (título incluso) não renderiza — nenhum título vazio,
 *   nenhum espaço institucional em branco. Nenhum Person é criado por
 *   esta tarefa; função/área permanece "Área em confirmação", não
 *   inventada.
 */
function QuemSomosPage() {
  const { people } = Route.useLoaderData();

  // Um único booleano compartilhado gate os DOIS sistemas de placeholder
  // desta página — as cinco imagens documentais (`FramedImage`, capítulos
  // 01-05) e os três retratos de pessoa ("Quem está por trás da MM"):
  // nenhum dos dois é conteúdo real, então nenhum dos dois vai para
  // produção final sem cadastro/imagem real aprovada (ver comentário de
  // topo do arquivo). VITE_STAGING_MODE já é uma convenção existente do
  // projeto (ver buildPageMeta acima e src/routes/__root.tsx/server.ts,
  // hoje usada para decisões de indexabilidade), não uma variável nova.
  // Continua um valor plano dentro do corpo do componente (não em escopo
  // de módulo), pela mesma razão de dead-code-elimination documentada em
  // index.tsx: uma build de produção real (DEV falso, PRESENTATION_MODE e
  // STAGING_MODE ausentes/falsos) precisa que este booleano — e tudo o
  // que ele condiciona abaixo — desapareça estaticamente, não apenas em
  // runtime.
  const showReviewVisuals =
    import.meta.env.DEV ||
    import.meta.env.VITE_PRESENTATION_MODE === "true" ||
    import.meta.env.VITE_STAGING_MODE === "true";

  return (
    <main className="pt-16 md:pt-20">
      <div className="shell">
        <Reveal className="max-w-3xl">
          <h1 className="display-xl">Quem somos</h1>
          <p className="lede mt-6 max-w-2xl text-muted-foreground">
            Uma redação que virou agência sem deixar de ser redação.
          </p>
        </Reveal>
      </div>

      <NarrativeSection
        index="01"
        label="Origem"
        width={showReviewVisuals ? "aside" : "wide"}
        lead="A MM Editorial nasceu da prática jornalística aplicada ao ambiente corporativo."
        aside={
          showReviewVisuals ? (
            <FramedImage label="Arquivo / origem" note="Imagem em curadoria" aspect="portrait" />
          ) : undefined
        }
      >
        <p className="body-text text-muted-foreground">
          Antes de ser agência, a MM é redação. Apuração, edição, repertório e relação direta com a
          imprensa formam a base de um trabalho que evoluiu para integrar estratégia de comunicação,
          reputação, conteúdo e visão de marca.
        </p>
      </NarrativeSection>

      <NarrativeSection
        index="02"
        label="Como pensamos comunicação"
        width={showReviewVisuals ? "aside" : "wide"}
        asideSide="start"
        lead="Comunicação relevante começa entendendo o negócio antes de escolher o canal."
        aside={
          showReviewVisuals ? (
            <FramedImage
              label="Bastidores editoriais"
              note="Imagem em curadoria"
              aspect="landscape"
              plateSide="left"
            />
          ) : undefined
        }
      >
        <p className="body-text text-muted-foreground">
          A MM combina inteligência de comunicação, estratégia de marca e rigor editorial para
          transformar temas corporativos em histórias que façam sentido para cada público.
        </p>
        <p className="body-text mt-4 text-muted-foreground">
          Assessoria de imprensa, conteúdo, digital, audiovisual, Media Training e projetos de marca
          não funcionam como frentes isoladas. Fazem parte da mesma estratégia: construir reputação,
          criar experiências e dar consistência à forma como uma empresa se comunica.
        </p>
      </NarrativeSection>

      <NarrativeSection
        index="03"
        label="Como trabalhamos"
        width={showReviewVisuals ? "aside" : "wide"}
        lead="Proximidade não significa fazer tudo sozinho. Significa acompanhar de perto o que importa."
        aside={
          showReviewVisuals ? (
            <FramedImage label="Trabalho em equipe" note="Imagem em curadoria" aspect="square" />
          ) : undefined
        }
      >
        <p className="flex items-start gap-3 body-text text-muted-foreground">
          <span aria-hidden className="mt-[0.4em] h-[0.6em] w-1 shrink-0 bg-brand" />
          Os clientes são acompanhados de perto pelos sócios, com participação estratégica nos
          projetos e o rigor editorial presente nas entregas.
        </p>
        <p className="body-text mt-4 text-muted-foreground">
          A MM trabalha com equipes e especialistas de acordo com cada desafio, mantendo
          proximidade, agilidade e consistência entre estratégia e execução.
        </p>
      </NarrativeSection>

      <NarrativeSection
        index="04"
        label="Repertório que atravessa setores"
        width={showReviewVisuals ? "aside" : "wide"}
        asideSide="start"
        lead="Experiência em um setor não precisa virar limite. Pode virar repertório."
        aside={
          showReviewVisuals ? (
            <FramedImage
              label="Repertório / campo"
              note="Imagem em curadoria"
              aspect="portrait"
              plateSide="left"
            />
          ) : undefined
        }
      >
        <p className="body-text text-muted-foreground">
          A trajetória da MM foi construída em ambientes corporativos de alta complexidade e com
          forte presença no setor automotivo. Esse aprendizado — lidar com temas técnicos, imprensa
          especializada, lançamentos, executivos, produtos e reputação — se transforma em método
          para outros mercados.
        </p>
        <p className="body-text mt-4 text-muted-foreground">
          No turismo, esse repertório encontra também uma experiência editorial especializada. A
          vivência de Marcel Vincenti no jornalismo de viagens amplia a capacidade da MM de
          compreender destinos, hotelaria, experiências e histórias que precisam disputar atenção em
          um mercado movido por conteúdo.
        </p>
        <p className="body-text mt-4 text-muted-foreground">
          O setor muda. O princípio permanece: entender profundamente o assunto antes de comunicar.
        </p>
      </NarrativeSection>

      <NarrativeSection
        index="05"
        label="Trajetória"
        width={showReviewVisuals ? "aside" : "wide"}
        lead="Décadas de experiência construíram repertório. O próximo projeto começa do zero."
        aside={
          showReviewVisuals ? (
            // Capítulo de fechamento da narrativa — não força o mesmo
            // template 01-04: crop paisagem (mais horizontal que os
            // demais) e placa laranja `strong` (deslocamento maior), o
            // "momento visual um pouco maior" pedido para este capítulo,
            // sem introduzir uma variante de grade nova/não testada.
            <FramedImage label="Trajetória" note="Imagem em curadoria" aspect="landscape" strong />
          ) : undefined
        }
      >
        <p className="body-text text-muted-foreground">
          A MM carrega uma trajetória de relações duradouras, projetos corporativos e convivência
          direta com empresas e imprensa. Esse histórico não serve para repetir fórmulas, mas para
          dar contexto às decisões de hoje.
        </p>
        <p className="body-text mt-4 text-muted-foreground">
          Cada cliente exige uma leitura própria de negócio, público, momento e reputação. É dessa
          combinação entre experiência acumulada e atenção ao presente que a MM continua construindo
          novos capítulos.
        </p>
      </NarrativeSection>

      {people.length > 0 || showReviewVisuals ? (
        <section aria-labelledby="quem-por-tras-title" className="shell py-16 md:py-24">
          <Reveal>
            <p className="meta text-brand-accent">Pessoas</p>
            <h2 id="quem-por-tras-title" className="display-lg mt-3 max-w-2xl">
              Quem está por trás da MM
            </h2>
          </Reveal>

          {people.length > 0 ? (
            <div className="mt-12 md:mt-16">
              <PeopleGrid people={people} />
            </div>
          ) : (
            <div className="mt-12 md:mt-16">
              <PeoplePlaceholderGrid />
            </div>
          )}
        </section>
      ) : null}

      <section className="bg-brand py-20 md:py-28">
        <div className="shell">
          <Reveal className="max-w-3xl">
            <p className="meta text-[color:var(--brand-on-accent)] opacity-80">Contato</p>
            <h2 className="display-lg mt-4 text-[color:var(--brand-on-accent)]">
              Seu próximo desafio de comunicação começa com uma conversa.
            </h2>
            <div className="mt-10">
              <Link
                to={contactCta.to}
                {...hashLinkProps(contactCta.hash)}
                className="group inline-flex items-center gap-3 border-2 border-[color:var(--brand-on-accent)] bg-[color:var(--brand-on-accent)] px-7 py-4 text-sm font-bold uppercase tracking-[0.08em] text-brand transition-colors duration-200 hover:bg-transparent hover:text-[color:var(--brand-on-accent)]"
              >
                {contactCta.label}
                <span
                  aria-hidden
                  className="transition-transform duration-300 group-hover:translate-x-1"
                >
                  →
                </span>
              </Link>
            </div>
          </Reveal>
        </div>
      </section>
    </main>
  );
}

/**
 * Placa laranja estrutural deslocada atrás de um placeholder editorial —
 * o acento pedido explicitamente ("offset backing plane"), nunca um
 * card com borda genérica. Reaproveita `EditorialImagePlaceholder` tal
 * como já existe (mesmos cantos/régua) em vez de recriar o dispositivo
 * de placeholder — só adiciona o campo de marca ao redor. O lado do
 * deslocamento (`plateSide`) acompanha o lado em que a imagem está na
 * composição da seção, então o laranja sempre "sai" em direção à borda
 * externa da página, nunca por baixo do texto adjacente. `strong` (só o
 * capítulo de Trajetória) aumenta o deslocamento para um momento visual
 * maior, sem criar um sistema novo. Mesmo componente reaproveitado pela
 * grade de retratos abaixo (`PeoplePlaceholderGrid`) — uma família visual
 * só, não duas.
 */
function FramedImage({
  label,
  note,
  aspect = "portrait",
  plateSide = "right",
  strong = false,
}: {
  label: string;
  note?: string;
  aspect?: "portrait" | "landscape" | "square";
  plateSide?: "left" | "right";
  strong?: boolean;
}) {
  return (
    <div className="relative">
      <span
        aria-hidden
        className={cn(
          "absolute h-full w-full bg-brand",
          strong ? "-bottom-5 md:-bottom-6" : "-bottom-3 md:-bottom-4",
          plateSide === "right"
            ? strong
              ? "-right-5 md:-right-6"
              : "-right-3 md:-right-4"
            : strong
              ? "-left-5 md:-left-6"
              : "-left-3 md:-left-4",
        )}
      />
      <EditorialImagePlaceholder
        label={label}
        aspect={aspect}
        className="relative"
        {...(note ? { note } : {})}
      />
    </div>
  );
}

/**
 * Retratos reais — dados de `getPeople()`. Ordem deliberadamente
 * invertida em relação à antiga PeopleList embutida no capítulo 03
 * (retrato → nome → função, não função → nome → retrato): é a direção
 * pedida para este momento dedicado ("image first; name directly
 * below; area/function below name"). Sem retrato cadastrado, degrada
 * para o texto sozinho — nenhuma imagem quebrada, nenhum placeholder
 * inventado no caminho de conteúdo real. Não cria uma segunda fonte de
 * dados de pessoas: os mesmos campos de `Person` que qualquer outro
 * consumidor de getPeople() já usa.
 */
function PeopleGrid({ people }: { people: Awaited<ReturnType<typeof getPeople>> }) {
  return (
    <div className="grid grid-cols-1 gap-10 sm:grid-cols-3 sm:gap-x-6 sm:gap-y-12 lg:gap-x-8">
      {people.map((person) => (
        <Reveal key={person.id}>
          {person.portrait ? (
            <img
              src={person.portrait.src}
              alt={person.portrait.alt}
              loading="lazy"
              className="aspect-[4/5] w-full object-cover"
            />
          ) : null}
          <h3 className="display-md mt-4">{person.name}</h3>
          <p className="meta mt-2 text-brand-accent">{person.role}</p>
          {person.shortBio ? (
            <p className="body-text mt-3 max-w-sm text-muted-foreground">{person.shortBio}</p>
          ) : null}
          {person.isSampleContent ? (
            <div className="mt-4">
              <SampleTag show={person.isSampleContent} />
            </div>
          ) : null}
        </Reveal>
      ))}
    </div>
  );
}

/**
 * Três placeholders de revisão — Marta, Mauro, Marcel Vincenti — só para
 * planejamento de layout (ver comentário de topo do arquivo e a tarefa
 * que os pediu). Nenhum Person é criado: isto é puro JSX condicionado a
 * `showReviewVisuals` (dev/apresentação/staging), nunca renderizado
 * em produção final sem cadastro real — ver a chamada condicional em
 * QuemSomosPage. Função/área é sempre o texto pendente explícito "Área
 * em confirmação", nunca um cargo inventado.
 */
const REVIEW_PEOPLE_PLACEHOLDERS = [
  { id: "review-marta", name: "Marta", plateSide: "right" },
  { id: "review-mauro", name: "Mauro", plateSide: "left" },
  { id: "review-marcel", name: "Marcel Vincenti", plateSide: "right" },
] as const;

function PeoplePlaceholderGrid() {
  return (
    <div className="grid grid-cols-1 gap-10 sm:grid-cols-3 sm:gap-x-6 sm:gap-y-12 lg:gap-x-8">
      {REVIEW_PEOPLE_PLACEHOLDERS.map((person) => (
        <Reveal key={person.id}>
          <FramedImage
            label="Retrato em curadoria"
            aspect="portrait"
            plateSide={person.plateSide}
          />
          <h3 className="display-md mt-4">{person.name}</h3>
          <p className="meta mt-2 text-brand-accent">Área em confirmação</p>
        </Reveal>
      ))}
    </div>
  );
}
