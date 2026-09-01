import type { Person } from "@/cms/types";
import { Reveal } from "./Reveal";
import { ThreadRule } from "./EditorialThread";
import { SampleTag } from "./SampleNotice";
import { cn } from "@/lib/utils";

type ArchiveFragment = { label: string; value: string };

type PeopleHistoryMovementProps = {
  people: Person[];

  /** Beat 02 — quem está por trás. */
  originStatement: string;
  originContinuation: string;
  proximityNote: string;

  /** Beat 03 — arquivo, momento quieto. Traços, não linha do tempo. */
  archiveLabel: string;
  archiveFragments: ArchiveFragment[];

  /** Beat 04 — profundidade, momento denso e mudança de escala. */
  depthPull: string;
  depthSupport: string;
  depthItems: string[];
};

/**
 * MOVIMENTO — quem está por trás / arquivo / profundidade.
 *
 * Substitui três `NarrativeSection` idênticas (antigos capítulos 02-04)
 * por UM movimento contínuo: uma declaração (02), um momento quieto de
 * arquivo (03) e um momento denso com mudança de escala (04) — sem a
 * moldura repetida de rótulo+lead+parágrafo+vão em branco. A Home segue
 * predominantemente branca aqui; a Capa já é o campo preto da
 * publicação. O laranja aparece apenas como marca pontual (índice,
 * papel de pessoas), nunca como massa.
 */
export function PeopleHistoryMovement({
  people,
  originStatement,
  originContinuation,
  proximityNote,
  archiveLabel,
  archiveFragments,
  depthPull,
  depthSupport,
  depthItems,
}: PeopleHistoryMovementProps) {
  return (
    <section className="py-20 md:py-28">
      {/* 02 — QUEM ESTÁ POR TRÁS */}
      <div className="shell">
        <ThreadRule index="02" label="Quem está por trás" />

        <div className="editorial-grid mt-10 items-start md:mt-14">
          <Reveal className="col-span-4 md:col-span-4 lg:col-span-6">
            <p className="display-md">{originStatement}</p>
            <p className="body-text mt-6 max-w-lg text-muted-foreground">{originContinuation}</p>
          </Reveal>

          <Reveal
            delay={100}
            className="col-span-4 border-t border-rule pt-4 md:col-span-2 lg:col-span-4 lg:col-start-9 lg:mt-2"
          >
            <p className="body-text text-muted-foreground">{proximityNote}</p>
          </Reveal>
        </div>

        {/* Zona pronta para pessoas — some por completo sem cadastro
            aprovado. Nenhum nome, cargo ou retrato é inventado aqui. */}
        {people.length > 0 ? (
          <div className="mt-16 md:mt-20">
            <PeopleRail people={people} />
          </div>
        ) : null}
      </div>

      {/* 03 — ARQUIVO (momento quieto) */}
      <div className="shell mt-24 md:mt-32">
        <ThreadRule index="03" label={archiveLabel} />
        <div className="mt-10 grid gap-x-8 gap-y-10 sm:grid-cols-3">
          {archiveFragments.map((fragment, i) => (
            <Reveal
              key={fragment.label}
              delay={i * 60}
              className={cn("border-t border-rule pt-4", i === 1 && "sm:mt-10")}
            >
              <p className="meta">{fragment.label}</p>
              <p className="body-text mt-3 text-muted-foreground">{fragment.value}</p>
            </Reveal>
          ))}
        </div>
      </div>

      {/* 04 — PROFUNDIDADE (momento denso, mudança de escala) */}
      <div className="shell mt-24 md:mt-32">
        <div className="editorial-grid items-start">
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
            <p className="meta text-brand-accent">04</p>
            <p className="display-lg mt-4 max-w-2xl font-bold leading-[0.98]">{depthPull}</p>
            <p className="body-text mt-6 max-w-md text-muted-foreground">{depthSupport}</p>
          </Reveal>
        </div>
      </div>
    </section>
  );
}

/**
 * Trilho de pessoas — não é grade de cards de equipe. Nomes tratados
 * tipograficamente, cargo como acento, retrato opcional, posição
 * alternada e assimétrica (documental, não corporativa).
 */
function PeopleRail({ people }: { people: Person[] }) {
  return (
    <div className="editorial-grid">
      {people.map((person, i) => (
        <article
          key={person.id}
          className={cn(
            "col-span-4 border-t border-rule pt-6 md:col-span-3",
            i % 2 === 1 ? "lg:col-span-5 lg:col-start-7 lg:mt-16" : "lg:col-span-5",
          )}
        >
          {person.portrait ? (
            <img
              src={person.portrait.src}
              alt={person.portrait.alt}
              loading="lazy"
              className="aspect-[4/5] w-full object-cover"
            />
          ) : null}
          <p className="meta mt-4 text-brand-accent">{person.role}</p>
          <h3 className="display-md mt-2">{person.name}</h3>
          {person.shortBio ? (
            <p className="body-text mt-3 max-w-sm text-muted-foreground">{person.shortBio}</p>
          ) : null}
          {person.isSampleContent ? (
            <div className="mt-4">
              <SampleTag show={person.isSampleContent} />
            </div>
          ) : null}
        </article>
      ))}
    </div>
  );
}
