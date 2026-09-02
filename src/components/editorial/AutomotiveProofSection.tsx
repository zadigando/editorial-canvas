import type { Client, HomeProofModule, ProofEvidence } from "@/cms/types";
import { cn } from "@/lib/utils";
import { ThreadFrame } from "./EditorialThread";
import { Reveal } from "./Reveal";
import { SampleTag } from "./SampleNotice";

type AutomotiveProofSectionProps = {
  module: HomeProofModule;
  clients: Client[];
};

const fragmentPlacement = [
  "col-span-4 md:col-span-4 lg:col-span-5 lg:col-start-2",
  "col-span-3 col-start-2 md:col-span-2 md:col-start-5 md:mt-16 lg:col-span-3 lg:col-start-9 lg:mt-24",
  "col-span-4 md:col-span-3 md:col-start-2 lg:col-span-4 lg:col-start-5 lg:mt-4",
];

const fragmentHeight = ["min-h-64", "min-h-52", "min-h-72"];

/**
 * Um capítulo-prova, não uma vitrine de logos. A peça principal estabelece
 * peso; fragmentos assimétricos acumulam repertório; nomes entram por último,
 * como índice documental. Sem mídia aprovada, os quadros assumem honestamente
 * a forma de registros tipográficos — nunca de fotografias/documentos falsos.
 */
export function AutomotiveProofSection({
  module,
  clients,
}: AutomotiveProofSectionProps) {
  const relationships = module.relationshipClientIds
    .map((id) => clients.find((client) => client.id === id))
    .filter((client): client is Client => Boolean(client));

  return (
    <section
      aria-labelledby="automotive-proof-title"
      className="relative -mt-8 pb-24 md:-mt-12 md:pb-32"
    >
      <div className="shell">
        <span aria-hidden className="block h-14 w-px bg-brand md:h-20" />

        <div className="flex items-baseline gap-4 border-t border-rule pt-3">
          <span className="meta text-brand-accent">05</span>
          <span className="meta">{module.label}</span>
          <span aria-hidden className="ml-auto h-px flex-1 bg-rule" />
        </div>

        <div className="editorial-grid mt-8 items-start md:mt-12">
          <Reveal className="col-span-4 md:col-span-4 lg:col-span-3">
            <h2 id="automotive-proof-title" className="display-md font-bold">
              {module.title}
            </h2>
            <p className="body-text mt-5 max-w-md text-muted-foreground">
              {module.introduction}
            </p>
            <div className="mt-6">
              <SampleTag show={module.isSampleContent} />
            </div>
          </Reveal>

          <Reveal
            delay={80}
            className="col-span-4 md:col-span-6 lg:col-span-8 lg:col-start-5"
          >
            <EvidenceFrame evidence={module.primary} primary />
          </Reveal>
        </div>

        <div className="editorial-grid mt-12 items-start md:mt-16 lg:mt-20">
          {module.fragments.map((fragment, index) => (
            <Reveal
              key={fragment.id}
              delay={index * 60}
              className={
                fragmentPlacement[index % fragmentPlacement.length] ??
                fragmentPlacement[0]!
              }
            >
              <EvidenceFrame
                evidence={fragment}
                index={index + 2}
                className={
                  fragmentHeight[index % fragmentHeight.length] ??
                  fragmentHeight[0]!
                }
              />
            </Reveal>
          ))}
        </div>

        {relationships.length > 0 ? (
          <div className="editorial-grid mt-20 items-start md:mt-28">
            <Reveal className="col-span-4 md:col-span-2 lg:col-span-3">
              <p className="meta text-brand-accent">Relações no arquivo</p>
              <p className="body-text mt-4 max-w-xs text-muted-foreground">
                Um índice de relações em validação — nomes, não marcas em uma
                parede.
              </p>
            </Reveal>

            <Reveal
              delay={80}
              className="col-span-4 md:col-span-4 lg:col-span-8 lg:col-start-5"
            >
              <ol className="border-t border-foreground">
                {relationships.map((client, index) => (
                  <li
                    key={client.id}
                    className="grid grid-cols-[2.5rem_1fr] items-baseline gap-x-3 border-b border-rule py-4 md:grid-cols-[3rem_1fr_auto] md:gap-x-5 md:py-5"
                  >
                    <span className="meta text-brand-accent">
                      {String(index + 1).padStart(2, "0")}
                    </span>
                    <span className="font-display text-2xl font-bold leading-none tracking-[-0.025em] md:text-3xl">
                      {client.name}
                    </span>
                    {client.sector ? (
                      <span className="col-start-2 mt-2 text-sm leading-snug text-muted-foreground md:col-start-auto md:mt-0 md:max-w-56 md:text-right">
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

function EvidenceFrame({
  evidence,
  primary = false,
  index = 1,
  className,
}: {
  evidence: ProofEvidence;
  primary?: boolean;
  index?: number;
  className?: string;
}) {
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
            className={cn(
              "w-full object-cover",
              primary ? "aspect-[16/10]" : "aspect-[4/3]",
            )}
          />
          <EvidenceCaption
            evidence={evidence}
            primary={primary}
            index={index}
          />
        </figure>
      ) : (
        <div
          className={cn(
            "flex flex-col p-5 md:p-7",
            primary ? "min-h-[23rem] md:min-h-[30rem] md:p-9" : "min-h-56",
            className,
          )}
        >
          <div className="flex items-start justify-between gap-6">
            <p className="meta text-brand-accent">{evidence.label}</p>
            <span className="meta text-foreground">
              {String(index).padStart(2, "0")}
            </span>
          </div>

          <div className="mt-auto pt-16">
            {evidence.context ? (
              <p className="mb-3 text-sm font-medium uppercase tracking-[0.12em] text-muted-foreground">
                {evidence.context}
              </p>
            ) : null}
            <h3
              className={cn(
                "font-display font-bold leading-[0.94] tracking-[-0.035em]",
                primary
                  ? "text-[clamp(3rem,7vw,7.5rem)]"
                  : "text-[clamp(2rem,4vw,4.25rem)]",
              )}
            >
              {evidence.title}
            </h3>
            <p className="mt-6 max-w-xs border-t border-rule pt-3 text-sm leading-snug text-muted-foreground">
              Registro visual pendente de aprovação.
            </p>
          </div>
        </div>
      )}
    </ThreadFrame>
  );
}

function EvidenceCaption({
  evidence,
  primary,
  index,
}: {
  evidence: ProofEvidence;
  primary: boolean;
  index: number;
}) {
  return (
    <figcaption className="grid grid-cols-[auto_1fr] gap-x-4 border-t border-rule p-5 md:p-7">
      <span className="meta text-brand-accent">
        {String(index).padStart(2, "0")}
      </span>
      <div>
        <p className="meta">{evidence.label}</p>
        <h3
          className={cn(
            "mt-2 font-display font-bold leading-none tracking-[-0.025em]",
            primary ? "text-3xl md:text-5xl" : "text-2xl md:text-3xl",
          )}
        >
          {evidence.title}
        </h3>
        {evidence.context ? (
          <p className="mt-2 text-sm text-muted-foreground">
            {evidence.context}
          </p>
        ) : null}
      </div>
    </figcaption>
  );
}
