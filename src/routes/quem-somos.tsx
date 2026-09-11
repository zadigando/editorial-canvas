import { createFileRoute, Link } from "@tanstack/react-router";
import { getPeople } from "@/cms";
import { NarrativeSection } from "@/components/editorial/NarrativeSection";
import { Reveal } from "@/components/editorial/Reveal";
import { SampleTag } from "@/components/editorial/SampleNotice";
import { EditorialImagePlaceholder } from "@/components/editorial/EditorialImagePlaceholder";
import { contactCta, hashLinkProps } from "@/config/site";
import { buildPageMeta } from "@/seo/meta";
import { organizationJsonLd } from "@/seo/structured-data";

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
 * publicação (NarrativeSection, Reveal) em vez de um template genérico
 * de "About Us": mesma tipografia, mesma régua, mesmo ritmo de capítulo.
 *
 * Escopo deliberadamente contido: origem jornalística, como a MM pensa
 * comunicação, como trabalha (proximidade dos sócios), repertório que
 * atravessa setores (automotivo como bagagem, não teto, com turismo
 * entrando por repertório/especialização editorial — nunca como aba ou
 * seção "Novos Mercados") e trajetória — sem cronologia inventada, sem
 * métrica, sem nome de cliente. A seção de repertório cita Marcel Vincenti
 * nominalmente pelo jornalismo de viagens (fato verificado, fornecido pelo
 * produto), mas isso não cria um Person/cadastro de equipe — ver
 * PENDING_CONTENT.md para o que ainda falta (equipe, por exemplo).
 */
function QuemSomosPage() {
  const { people } = Route.useLoaderData();

  // See src/routes/index.tsx's identical constant and its comment: this
  // must live inside the component body, not at module scope, so a real
  // production build can fully dead-code-eliminate it (and everything it
  // gates below) — verified against actual .output/public build output,
  // not assumed.
  const showPresentationPreview =
    import.meta.env.DEV || import.meta.env.VITE_PRESENTATION_MODE === "true";

  return (
    <main className="pb-24 pt-16 md:pb-32 md:pt-20">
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
        width="wide"
        lead="A MM Editorial nasceu da prática jornalística aplicada ao ambiente corporativo."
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
        width="wide"
        lead="Comunicação relevante começa entendendo o negócio antes de escolher o canal."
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
        width={people.length === 0 && showPresentationPreview ? "aside" : "wide"}
        lead="Proximidade não significa fazer tudo sozinho. Significa acompanhar de perto o que importa."
        aside={
          people.length === 0 && showPresentationPreview ? (
            // Composição de apresentação evoluída: já não é uma imagem
            // institucional genérica — comunica o modelo pretendido de
            // retrato profissional individual, repetível por sócio/pessoa
            // (duas peças "Retrato individual", não uma, para deixar claro
            // que o padrão se repete por pessoa), mais uma peça secundária
            // de trabalho editorial fechando a composição. A quantidade de
            // peças é ilustrativa de um padrão, nunca uma contagem real de
            // equipe — nenhum nome, cargo ou rosto é inventado. Envolvida
            // por um campo laranja sólido (`bg-brand`, mesmo token de
            // MetricsStrip/MetricsPreview): o único momento de laranja
            // "cheio" desta página, propositalmente ligado ao instante em
            // que a proximidade das pessoas é o assunto — cada retrato
            // continua sobre seu próprio fundo claro (`bg-muted`, interno
            // ao EditorialImagePlaceholder), então o laranja funciona como
            // moldura, não como fundo de texto. Reaproveita o mesmo
            // EditorialImagePlaceholder (não um novo componente) para não
            // tocar sua marcação interna e o teste que conta seus
            // aria-hidden.
            <div className="bg-brand p-4 md:p-6">
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-4">
                  <EditorialImagePlaceholder
                    label="Retrato individual"
                    note="Imagem em curadoria"
                  />
                  <EditorialImagePlaceholder
                    label="Retrato individual"
                    note="Imagem em curadoria"
                  />
                </div>
                <EditorialImagePlaceholder label="Dia a dia" aspect="landscape" />
              </div>
            </div>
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

        {people.length > 0 ? (
          <div className="mt-12 md:mt-16">
            <PeopleList people={people} />
          </div>
        ) : null}
      </NarrativeSection>

      <NarrativeSection
        index="04"
        label="Repertório que atravessa setores"
        width="wide"
        lead="Experiência em um setor não precisa virar limite. Pode virar repertório."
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
        width="wide"
        lead="Décadas de experiência construíram repertório. O próximo projeto começa do zero."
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

      <div className="shell mt-16 md:mt-20">
        <Reveal>
          <Link
            to={contactCta.to}
            {...hashLinkProps(contactCta.hash)}
            className="group inline-flex items-baseline gap-2 font-sans text-[0.9375rem] font-bold tracking-[-0.005em] text-foreground transition-colors hover:text-brand-accent"
          >
            {contactCta.label}
            <span
              aria-hidden
              className="text-brand transition-transform duration-300 group-hover:translate-x-1"
            >
              →
            </span>
          </Link>
        </Reveal>
      </div>
    </main>
  );
}

/**
 * Lista leve de pessoas — não a coreografia alternada/assimétrica da
 * Home (PeopleRail, interna a PeopleHistoryMovement): aqui o papel é só
 * apresentar quem está por trás do trabalho, não repetir o mesmo momento
 * visual da Home. Some por completo sem cadastro aprovado (ver chamada
 * condicional acima) — nenhum nome, cargo ou retrato é inventado.
 *
 * Renderiza `person.portrait` quando existir — o modelo real que a
 * composição de placeholders acima (`aside`) ilustra: um retrato
 * profissional por pessoa, no mesmo tratamento visual (`aspect-[4/5]`,
 * `object-cover`) que PeopleRail já usa na Home. Sem retrato cadastrado,
 * o card degrada graciosamente para o texto sozinho — nenhuma imagem
 * quebrada, nenhum placeholder inventado no caminho de conteúdo real.
 */
function PeopleList({ people }: { people: Awaited<ReturnType<typeof getPeople>> }) {
  return (
    <div className="editorial-grid gap-y-8">
      {people.map((person) => (
        <Reveal
          key={person.id}
          className="col-span-4 border-t border-rule pt-4 md:col-span-3 lg:col-span-4"
        >
          {person.portrait ? (
            <img
              src={person.portrait.src}
              alt={person.portrait.alt}
              loading="lazy"
              className="mb-4 aspect-[4/5] w-full object-cover"
            />
          ) : null}
          <p className="meta text-brand-accent">{person.role}</p>
          <h3 className="display-md mt-2">{person.name}</h3>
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
