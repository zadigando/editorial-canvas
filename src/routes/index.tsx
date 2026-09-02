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
import { PeopleSection } from "@/components/editorial/PeopleSection";
import { ThreadSpine, ThreadRule } from "@/components/editorial/EditorialThread";
import { ContactLinks } from "@/components/layout/ContactLinks";
import { siteConfig } from "@/config/site";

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

      {/* 02-04 — A MM POR DENTRO / PROXIMIDADE / ARQUIVO / PROFUNDIDADE */}
      <PeopleHistoryMovement
        people={people}
        originStatement="A MM Editorial nasceu da prática jornalística aplicada ao ambiente corporativo."
        originContinuation="O que entregamos não é volume de disparos — é a construção de um repertório público consistente para cada cliente."
        proximityLines={["O sócio atende.", "O sócio escreve."]}
        archiveLabel="Arquivo"
        archiveFragments={[
          { label: "Origem", value: "Redação e assessoria aplicadas à indústria." },
          { label: "Método", value: "Apuração, edição, relação direta com imprensa." },
          { label: "Tempo", value: "Mais de uma década ao lado de grandes histórias." },
        ]}
        depthPull="Poucas contas. Muita profundidade."
        depthSupport="Grandes companhias não precisam de mais barulho; precisam de alguém que entenda o que está em jogo em cada anúncio. Escala, aqui, é medida pela relevância do que é publicado — não pelo tamanho do time."
        depthItems={[
          "Comunicação corporativa e assessoria de imprensa",
          "Textos escritos por jornalistas, não por templates",
          "Relacionamento direto com editorias especializadas",
        ]}
      />

      {/* 05 — PROVA: módulo inteiro sujeito a publicação/aprovação no provider */}
      {proofModule ? (
        <AutomotiveProofSection module={proofModule} clients={clients} />
      ) : null}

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
          {siteConfig.legalName}. Atendimento conduzido diretamente pelos
          sócios.
        </p>
      </NarrativeSection>
    </main>
  );
}
