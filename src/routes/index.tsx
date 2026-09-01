import { createFileRoute, Link } from "@tanstack/react-router";
import { buildHomeStream, getClients, getPeople } from "@/cms";
import { HeroCover } from "@/components/editorial/HeroCover";
import { NarrativeSection } from "@/components/editorial/NarrativeSection";
import { EditorialStream } from "@/components/editorial/EditorialStream";
import { PeopleSection } from "@/components/editorial/PeopleSection";
import { ThreadSpine, ThreadRule } from "@/components/editorial/EditorialThread";
import { SampleTag } from "@/components/editorial/SampleNotice";
import { ContactLinks } from "@/components/layout/ContactLinks";
import { siteConfig } from "@/config/site";

const title = "MM Editorial — Publicação viva de histórias corporativas";
const description =
  "Agência boutique de comunicação corporativa e assessoria de imprensa. Pequena em estrutura, grande nas histórias que ajuda a contar.";

export const Route = createFileRoute("/")({
  loader: async () => {
    const [stream, clients, people] = await Promise.all([
      buildHomeStream(),
      getClients(),
      getPeople(),
    ]);
    return { stream, clients, people };
  },
  head: () => ({
    meta: [
      { title },
      { name: "description", content: description },
      { property: "og:title", content: title },
      { property: "og:description", content: description },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Home,
});

function Home() {
  const { stream, clients, people } = Route.useLoaderData();
  const automotive = clients.filter((c) => c.sector?.startsWith("Automotivo"));

  return (
    <main>
      {/* 01 — CAPA */}
      <HeroCover
        index="01"
        kicker="Edição contínua"
        title="Pequena para escolher. Grande para durar."
        lede="A MM Editorial é uma redação boutique — sócios que apuram, escrevem e defendem cada história como se fosse a própria marca. Este site é o registro contínuo desse trabalho, não um catálogo de serviços."
        standfirst={[
          "Comunicação corporativa e assessoria de imprensa para companhias que precisam ser lidas, não apenas divulgadas.",
          "Um novo capítulo começa: a mesma prática editorial, construída ao longo de mais de uma década, agora voltada a novas indústrias.",
        ]}
        media={{ mode: "art" }}
      />

      <ThreadSpine />

      {/* 02 — QUEM É A MM */}
      <NarrativeSection
        index="02"
        label="Quem é a MM"
        width="split"
        lead="Somos uma redação antes de sermos uma agência."
        aside={
          <p className="body-text text-muted-foreground">
            Trabalhamos com um número deliberadamente pequeno de contas para que
            cada história receba tempo de apuração, leitura crítica e edição. A
            estrutura enxuta não é limitação: é o que permite que os sócios
            estejam dentro de cada pauta, do briefing à checagem final.
          </p>
        }
      >
        <p className="body-text text-muted-foreground">
          A MM Editorial nasceu da prática jornalística aplicada ao ambiente
          corporativo. O que entregamos não é volume de disparos — é a
          construção de um repertório público consistente para cada cliente.
        </p>
      </NarrativeSection>

      {/* 03 — HISTÓRIA EM MOVIMENTO */}
      <NarrativeSection
        index="03"
        label="História em movimento"
        width="wide"
        lead="Uma década e meia de pautas que continuaram valendo depois da publicação."
      >
        <div className="grid gap-px bg-rule sm:grid-cols-3">
          {[
            { k: "Origem", v: "Redação e assessoria aplicadas à indústria" },
            { k: "Foco", v: "Automotivo, transporte e tecnologia" },
            { k: "Método", v: "Apuração, edição, relação com imprensa" },
          ].map((row) => (
            <div key={row.k} className="bg-background p-5">
              <p className="meta">{row.k}</p>
              <p className="body-text mt-3">{row.v}</p>
            </div>
          ))}
        </div>
      </NarrativeSection>

      <ThreadSpine />

      {/* 04 — ESCALA SEM VOLUME */}
      <NarrativeSection
        index="04"
        label="Escala sem volume"
        width="aside"
        lead="Poucas contas. Muita profundidade."
        aside={
          <ul className="space-y-4">
            {[
              "Atendimento conduzido pelos sócios",
              "Textos escritos por jornalistas, não por templates",
              "Relacionamento direto com editorias especializadas",
            ].map((item) => (
              <li key={item} className="border-t border-rule pt-3 body-text">
                {item}
              </li>
            ))}
          </ul>
        }
      >
        <p className="body-text text-muted-foreground">
          Grandes companhias não precisam de mais barulho; precisam de alguém que
          entenda o que está em jogo em cada anúncio. Escala, aqui, é medida pela
          relevância do que é publicado — não pelo tamanho do time.
        </p>
      </NarrativeSection>

      {/* 05 — AUTOMOTIVO COMO EXPERIÊNCIA */}
      <NarrativeSection
        index="05"
        label="Automotivo como experiência"
        width="full"
        lead="O setor que exige entender engenharia, cadeia produtiva e política industrial ao mesmo tempo."
      >
        {automotive.length > 0 ? (
          <ul className="editorial-grid mt-2">
            {automotive.map((client) => (
              <li key={client.id} className="col-span-2 md:col-span-2 lg:col-span-3">
                <div className="thread-hover border-t border-rule pt-4">
                  <p className="display-md">{client.name}</p>
                  {client.sector ? <p className="meta mt-3">{client.sector}</p> : null}
                  <div className="mt-4">
                    <SampleTag show={client.isSampleContent} />
                  </div>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="body-text max-w-xl text-muted-foreground">
            A relação de clientes é publicada apenas após aprovação de cada
            companhia. Enquanto isso, o repertório vive nos cases.
          </p>
        )}
        <p className="mt-8">
          <Link to="/clientes" className="meta text-foreground underline underline-offset-8">
            Ver clientes
          </Link>
        </p>
      </NarrativeSection>

      <ThreadSpine />

      {/* 06 — NOVOS CAPÍTULOS */}
      <NarrativeSection
        index="06"
        label="Novos capítulos"
        width="split"
        lead="A publicação segue aberta."
        aside={
          <div className="space-y-4">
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
                <span className="display-md">{link.label}</span>
                <span className="meta">→</span>
              </Link>
            ))}
          </div>
        }
      >
        <p className="body-text text-muted-foreground">
          Cada frente do trabalho tem sua própria seção nesta publicação. Elas
          não são vitrines de serviço: são o registro contínuo do que temos
          ajudado a colocar em circulação.
        </p>
      </NarrativeSection>

      {/* 07 — PESSOAS (oculta sem cadastro) */}
      <PeopleSection people={people} index="07" label="Pessoas" />

      {/* 08 — EDITORIAL STREAM */}
      <section id="stream" className="shell py-16 md:py-24">
        <ThreadRule index="08" label="Fluxo editorial" />
        <p className="lede mt-8 max-w-xl">
          O que está em circulação agora, na ordem em que a redação decidiu
          apresentar.
        </p>
        <div className="mt-12">
          <EditorialStream items={stream} />
        </div>
      </section>

      <ThreadSpine />

      {/* 09 — CONTATO */}
      <NarrativeSection
        index="09"
        label="Contato"
        width="aside"
        lead="Se existe uma história para ser bem contada, começa por uma conversa."
        aside={<ContactLinks className="mt-0" />}
      >
        <p className="body-text text-muted-foreground">
          {siteConfig.legalName}. Atendimento conduzido diretamente pelos sócios.
        </p>
      </NarrativeSection>
    </main>
  );
}
