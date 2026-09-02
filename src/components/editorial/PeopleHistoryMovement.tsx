import type { Person } from "@/cms/types";
import { Reveal } from "./Reveal";
import { ThreadRule } from "./EditorialThread";
import { SampleTag } from "./SampleNotice";
import { cn } from "@/lib/utils";

type ArchiveFragment = { label: string; value: string };

type PeopleHistoryMovementProps = {
  people: Person[];

  /** Beat 02 — a MM por dentro (quieto, abertura). */
  originStatement: string;
  originContinuation: string;

  /** Beat novo — proximidade. Duas linhas curtas, sem parágrafo de apoio;
   * a evidência (papel de pessoas) mora logo abaixo, não ao lado. */
  proximityLines: [string, string];

  /** Beat 03 — arquivo, momento quieto. Traços, não linha do tempo. */
  archiveLabel: string;
  archiveFragments: ArchiveFragment[];

  /** Beat 04 — profundidade, momento denso e mudança de escala. */
  depthPull: string;
  depthSupport: string;
  depthItems: string[];
};

/**
 * MOVIMENTO — a MM por dentro / proximidade / arquivo / profundidade.
 *
 * Substitui `NarrativeSection`s idênticas (antigos capítulos 02-04) por UM
 * movimento contínuo, sem a moldura repetida de rótulo+lead+parágrafo+vão
 * em branco. Quatro momentos com ritmo deliberado — quieto (02, abertura) →
 * proximidade (declaração curta e esparsa + papel de pessoas como
 * evidência) → arquivo (03, quieto) → profundidade (04, denso, mudança de
 * escala) — para que os dois momentos de maior peso tipográfico (a
 * declaração de proximidade e o pull de profundidade) nunca fiquem
 * consecutivos. A Home segue predominantemente branca aqui; a Capa já é o
 * campo preto da publicação. O laranja aparece apenas como marca pontual
 * (índice, papel de pessoas), nunca como massa.
 */
export function PeopleHistoryMovement({
  people,
  originStatement,
  originContinuation,
  proximityLines,
  archiveLabel,
  archiveFragments,
  depthPull,
  depthSupport,
  depthItems,
}: PeopleHistoryMovementProps) {
  return (
    <section className="py-20 md:py-28">
      {/* 02 — A MM POR DENTRO (quieto, abertura; sem depender de pessoas
          cadastradas) */}
      <div className="shell">
        <ThreadRule index="02" label="A MM por dentro" />

        <div className="mt-10 md:mt-14">
          <Reveal className="max-w-2xl">
            <p className="display-md">{originStatement}</p>
            <p className="body-text mt-6 max-w-lg text-muted-foreground">{originContinuation}</p>
          </Reveal>
        </div>
      </div>

      {/* PROXIMIDADE — declaração curta, não outra Capa: duas linhas,
          sem parágrafo de apoio, sem lista. O papel de pessoas é a
          evidência dessa declaração e mora logo abaixo dela; some por
          completo sem cadastro aprovado — nenhum nome, cargo ou retrato
          é inventado aqui. */}
      <div className="shell mt-16 md:mt-20">
        <Reveal>
          <p className="display-lg">{proximityLines[0]}</p>
        </Reveal>
        <Reveal delay={90}>
          <p className="display-lg">{proximityLines[1]}</p>
        </Reveal>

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
