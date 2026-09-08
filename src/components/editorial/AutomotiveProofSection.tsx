import type { Client, HomeProofModule, ProofEvidence } from "@/cms/types";
import { cn } from "@/lib/utils";
import { ThreadFrame } from "./EditorialThread";
import { Reveal } from "./Reveal";

type AutomotiveProofSectionProps = {
  index: string;
  module: HomeProofModule;
  clients: Client[];
  /** Declaração de profundidade — voz de marca, não conteúdo de CMS. */
  depthPull: string;
  depthSupport: string;
  depthItems: string[];
};

/**
 * PROFUNDIDADE + PROVA HISTÓRICA + RELAÇÕES — um único capítulo, não três.
 *
 * Abre com a ideia abstrata ("Poucas contas. Muita profundidade."),
 * desce para UMA evidência dominante e UMA evidência secundária — cada
 * uma com uma frase que explica o que aconteceu, qual foi a operação da
 * MM e por que isso demonstra profundidade, não só um rótulo bonito e
 * indecifrável — e fecha com o índice de relações. Não é uma vitrine de
 * logos; a peça principal estabelece peso, a secundária complementa sem
 * repetir a mesma leitura, os nomes entram por último, como índice
 * documental. Sem mídia aprovada, os quadros assumem honestamente a
 * forma de registros tipográficos — nunca de fotografias/documentos
 * falsos.
 */
/**
 * Rótulo honesto de classificação da relação — nunca implica "cliente
 * atual" por omissão. `relationshipLabel` (texto explícito aprovado)
 * sempre vence; sem ele, só `isCurrent` (booleano confirmado) decide
 * entre os dois rótulos padrão. Uma marca sem nenhum dos dois campos
 * (status ainda não confirmado) não recebe rótulo algum — nunca inventado.
 */
function relationshipStatusLabel(client: Client): string | null {
  if (client.relationshipLabel) return client.relationshipLabel;
  if (client.isCurrent === true) return "Cliente atual";
  if (client.isCurrent === false) return "Relação histórica";
  return null;
}

export function AutomotiveProofSection({
  index,
  module,
  clients,
  depthPull,
  depthSupport,
  depthItems,
}: AutomotiveProofSectionProps) {
  const relationships = module.relationshipClientIds
    .map((id) => clients.find((client) => client.id === id))
    .filter((client): client is Client => Boolean(client));

  return (
    <section aria-labelledby="depth-proof-title" className="relative pb-16 md:pb-20">
      <div className="shell">
        {/* O fio começa dentro deste capítulo. A altura líquida da
            transição permanece 24/32px, sem a antiga margem negativa
            que invadia as logos do trilho anterior. */}
        <span aria-hidden className="block h-6 w-px bg-brand md:h-8" />

        <div className="flex items-baseline gap-4 border-t border-rule pt-3">
          <span className="chapter-marker chapter-number shrink-0 text-brand-accent">{index}</span>
          <span className="chapter-marker">{module.label}</span>
          <span aria-hidden className="ml-auto h-px flex-1 bg-rule" />
        </div>

        {/* DECLARAÇÃO DE PROFUNDIDADE */}
        <div className="editorial-grid mt-10 items-start md:mt-14">
          <Reveal
            delay={100}
            className="order-2 col-span-4 md:col-span-2 lg:order-1 lg:col-span-3"
          >
            <ul>
              {depthItems.map((item) => (
                <li key={item} className="border-t border-rule py-4 body-text">
                  {item}
                </li>
              ))}
            </ul>
          </Reveal>

          <Reveal className="order-1 col-span-4 md:col-span-6 lg:order-2 lg:col-span-8 lg:col-start-5">
            <h2
              id="depth-proof-title"
              className="display-lg max-w-2xl font-bold leading-[0.98]"
            >
              {depthPull}
            </h2>
            <p className="body-text mt-6 max-w-md text-muted-foreground">{depthSupport}</p>
          </Reveal>
        </div>

        {/* PONTE + EVIDÊNCIA PRINCIPAL */}
        <div className="editorial-grid mt-16 items-start md:mt-20 lg:mt-24">
          <Reveal className="col-span-4 md:col-span-4 lg:col-span-3 lg:pt-20">
            <h3 className="display-md font-bold">{module.title}</h3>
            <p className="body-text mt-5 max-w-md font-normal text-muted-foreground">
              {module.introduction}
            </p>
          </Reveal>

          <Reveal
            delay={80}
            className="col-span-4 md:col-span-6 lg:col-span-8 lg:col-start-5"
          >
            <PrimaryEvidence evidence={module.primary} />
          </Reveal>
        </div>

        {/* EVIDÊNCIA SECUNDÁRIA — uma só, escolhida pela evidência factual mais
            clara; as demais operações do arquivo ficam para Cases/Clientes. */}
        {module.fragments.length > 0 ? (
          <div className="editorial-grid mt-12 items-start md:mt-16 lg:mt-20">
            {module.fragments.map((fragment) => (
              <Reveal
                key={fragment.id}
                className="col-span-4 md:col-span-4 lg:col-span-5 lg:col-start-8 lg:mt-12"
              >
                <EvidenceFragment evidence={fragment} index={2} />
              </Reveal>
            ))}
          </div>
        ) : null}

        {relationships.length > 0 ? (
          <div className="editorial-grid mt-20 items-start md:mt-28">
            <Reveal className="col-span-4 md:col-span-2 lg:col-span-3">
              <p className="meta text-brand-accent">Relações no arquivo</p>
              <p className="body-text mt-4 max-w-sm font-normal text-muted-foreground">
                Marcas e operações que já passaram pela redação.
              </p>
            </Reveal>

            <Reveal
              delay={80}
              className="col-span-4 md:col-span-4 lg:col-span-8 lg:col-start-5"
            >
              <ol className="border-t border-foreground">
                {relationships.map((client, idx) => (
                  <li
                    key={client.id}
                    className="grid grid-cols-[2.5rem_1fr] items-baseline gap-x-3 border-b border-rule py-4 md:grid-cols-[3rem_1fr_auto] md:gap-x-5 md:py-5"
                  >
                    <span className="meta text-brand-accent">
                      {String(idx + 1).padStart(2, "0")}
                    </span>
                    <div>
                      {client.logoLight ? (
                        <img
                          src={client.logoLight.src}
                          alt={client.name}
                          width={client.logoLight.width}
                          height={client.logoLight.height}
                          loading="lazy"
                          className="h-7 w-auto object-contain md:h-9"
                        />
                      ) : (
                        <span className="font-display text-2xl font-bold leading-none tracking-[-0.025em] md:text-3xl">
                          {client.name}
                        </span>
                      )}
                      {relationshipStatusLabel(client) ? (
                        <span className="meta mt-1 block text-muted-foreground">
                          {relationshipStatusLabel(client)}
                        </span>
                      ) : null}
                    </div>
                    {client.sector ? (
                      <span className="col-start-2 mt-2 text-[0.9375rem] leading-snug text-muted-foreground md:col-start-auto md:mt-0 md:max-w-64 md:text-right md:text-base">
                        {client.sector}
                      </span>
                    ) : null}
                  </li>
                ))}
              </ol>
            </Reveal>
          </div>
        ) : null}
      </div>
    </section>
  );
}

function PrimaryEvidence({ evidence }: { evidence: ProofEvidence }) {
  return (
    <ThreadFrame className="overflow-hidden bg-surface">
      {evidence.media ? (
        <figure>
          <img
            src={evidence.media.src}
            alt={evidence.media.alt}
            width={evidence.media.width}
            height={evidence.media.height}
            loading="lazy"
            className="aspect-[16/10] w-full object-cover"
          />
          <PrimaryCaption evidence={evidence} />
        </figure>
      ) : (
        <div className="flex min-h-[23rem] flex-col p-5 md:min-h-[30rem] md:p-9">
          <EvidenceMeta evidence={evidence} index={1} />
          <span aria-hidden className="mt-7 block h-px w-24 bg-brand" />

          <div className="mt-auto pt-16">
            {evidence.context ? (
              <p className="mb-3 text-[0.9375rem] font-medium uppercase tracking-[0.1em] text-muted-foreground md:text-base">
                {evidence.context}
              </p>
            ) : null}
            <h3 className="font-display text-[clamp(3rem,7vw,7.5rem)] font-bold leading-[0.94] tracking-[-0.035em]">
              {evidence.title}
            </h3>
            {evidence.detail ? (
              <p className="body-text mt-6 max-w-md text-muted-foreground">{evidence.detail}</p>
            ) : null}
            <span aria-hidden className="mt-7 block h-px w-full bg-rule" />
          </div>
        </div>
      )}
    </ThreadFrame>
  );
}

function EvidenceFragment({
  evidence,
  index,
}: {
  evidence: ProofEvidence;
  index: number;
}) {
  if (evidence.kind === "press") {
    return <TypographyEvidence evidence={evidence} index={index} />;
  }

  if (evidence.kind === "event") {
    return <DocumentEvidence evidence={evidence} index={index} />;
  }

  if (evidence.kind === "publication") {
    return <PublicationEvidence evidence={evidence} index={index} />;
  }

  return <FramedEvidence evidence={evidence} index={index} />;
}

function TypographyEvidence({
  evidence,
  index,
}: {
  evidence: ProofEvidence;
  index: number;
}) {
  return (
    <article className="border-y border-foreground py-5 md:py-7">
      <EvidenceMeta evidence={evidence} index={index} />
      {evidence.media ? (
        <EvidenceImage evidence={evidence} className="mt-7 aspect-[16/10]" />
      ) : null}
      <div className="mt-12 md:mt-16">
        <EvidenceContext evidence={evidence} />
        <EvidenceTitle evidence={evidence} />
        <EvidenceDetail evidence={evidence} />
      </div>
      <div aria-hidden className="mt-8 flex items-center gap-3">
        <span className="h-1 w-14 bg-brand" />
        <span className="h-px flex-1 bg-rule" />
      </div>
    </article>
  );
}

function DocumentEvidence({
  evidence,
  index,
}: {
  evidence: ProofEvidence;
  index: number;
}) {
  return (
    <article className="relative border-y border-rule py-3 pl-6 pr-3 md:pl-7">
      <span
        aria-hidden
        className="absolute inset-y-0 left-0 w-1 bg-foreground"
      />
      <span
        aria-hidden
        className="absolute bottom-0 left-0 h-14 w-1 bg-brand"
      />
      <EvidenceMeta evidence={evidence} index={index} />
      {evidence.media ? (
        <EvidenceImage evidence={evidence} className="mt-6 aspect-[4/5]" />
      ) : null}
      <div className="mb-3 mt-16 md:mt-20">
        <EvidenceContext evidence={evidence} />
        <EvidenceTitle evidence={evidence} compact />
        <EvidenceDetail evidence={evidence} />
      </div>
    </article>
  );
}

function PublicationEvidence({
  evidence,
  index,
}: {
  evidence: ProofEvidence;
  index: number;
}) {
  return (
    <article className="border border-foreground p-2">
      <div className="flex min-h-72 flex-col border border-rule p-5 md:min-h-80 md:p-7">
        <EvidenceMeta evidence={evidence} index={index} />
        {evidence.media ? (
          <EvidenceImage
            evidence={evidence}
            className="mt-7 aspect-[3/4] bg-surface object-contain"
          />
        ) : null}
        <div className="mt-auto pt-16">
          <EvidenceContext evidence={evidence} />
          <EvidenceTitle evidence={evidence} />
          <EvidenceDetail evidence={evidence} />
          <span aria-hidden className="mt-7 block h-1 w-16 bg-brand" />
        </div>
      </div>
    </article>
  );
}

function FramedEvidence({
  evidence,
  index,
}: {
  evidence: ProofEvidence;
  index: number;
}) {
  return (
    <ThreadFrame className="flex min-h-64 flex-col p-5 md:p-7">
      <EvidenceMeta evidence={evidence} index={index} />
      {evidence.media ? (
        <EvidenceImage evidence={evidence} className="mt-7 aspect-[4/3]" />
      ) : null}
      <div className="mt-auto pt-14">
        <EvidenceContext evidence={evidence} />
        <EvidenceTitle evidence={evidence} />
        <EvidenceDetail evidence={evidence} />
      </div>
    </ThreadFrame>
  );
}

function EvidenceMeta({
  evidence,
  index,
}: {
  evidence: ProofEvidence;
  index: number;
}) {
  return (
    <div className="flex items-start justify-between gap-5">
      <p className="meta text-brand-accent">{evidence.label}</p>
      <span className="meta text-foreground">
        {String(index).padStart(2, "0")}
      </span>
    </div>
  );
}

function EvidenceContext({ evidence }: { evidence: ProofEvidence }) {
  if (!evidence.context) return null;

  return (
    <p className="mb-3 text-[0.9375rem] font-medium uppercase tracking-[0.1em] text-muted-foreground md:text-base">
      {evidence.context}
    </p>
  );
}

function EvidenceTitle({
  evidence,
  compact = false,
}: {
  evidence: ProofEvidence;
  compact?: boolean;
}) {
  return (
    <h3
      className={cn(
        "font-display font-bold leading-[0.96] tracking-[-0.035em]",
        compact
          ? "text-[clamp(2rem,3.5vw,3.5rem)]"
          : "text-[clamp(2rem,4vw,4.25rem)]",
      )}
    >
      {evidence.title}
    </h3>
  );
}

function EvidenceDetail({ evidence }: { evidence: ProofEvidence }) {
  if (!evidence.detail) return null;

  return <p className="body-text mt-4 max-w-sm text-muted-foreground">{evidence.detail}</p>;
}

function EvidenceImage({
  evidence,
  className,
}: {
  evidence: ProofEvidence;
  className?: string;
}) {
  if (!evidence.media) return null;

  return (
    <img
      src={evidence.media.src}
      alt={evidence.media.alt}
      width={evidence.media.width}
      height={evidence.media.height}
      loading="lazy"
      className={cn("w-full object-cover", className)}
    />
  );
}

function PrimaryCaption({ evidence }: { evidence: ProofEvidence }) {
  return (
    <figcaption className="grid grid-cols-[auto_1fr] gap-x-4 border-t border-rule p-5 md:p-7">
      <span className="meta text-brand-accent">01</span>
      <div>
        <p className="meta">{evidence.label}</p>
        <h3 className="mt-2 font-display text-3xl font-bold leading-none tracking-[-0.025em] md:text-5xl">
          {evidence.title}
        </h3>
        {evidence.context ? (
          <p className="mt-3 text-base leading-snug text-muted-foreground">
            {evidence.context}
          </p>
        ) : null}
        {evidence.detail ? (
          <p className="body-text mt-3 max-w-sm text-muted-foreground">{evidence.detail}</p>
        ) : null}
      </div>
    </figcaption>
  );
}
