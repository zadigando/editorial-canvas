import type { Person } from "@/cms/types";
import { Reveal } from "./Reveal";
import { ThreadRule } from "./EditorialThread";
import { SampleTag } from "./SampleNotice";
import { cn } from "@/lib/utils";

type MethodNote = { label: string; value: string };

type PeopleHistoryMovementProps = {
  id?: string;
  index: string;
  label: string;
  people: Person[];

  /** Abertura — quieto. */
  originStatement: string;
  originContinuation: string;

  /** Proximidade — duas linhas curtas, sem parágrafo de apoio; a
   * evidência (papel de pessoas) mora logo abaixo, não ao lado. */
  proximityLines: [string, string];

  /** Camada leve de método/tempo — não é mais um capítulo próprio de
   * Arquivo, apenas dois traços quietos fechando este movimento. */
  methodNotes: MethodNote[];
};

/**
 * MOVIMENTO — a MM por dentro / proximidade / método.
 *
 * Um único capítulo (03), não quatro. A profundidade histórica e sua
 * prova concreta (evidência automotiva, relações) moram no capítulo
 * seguinte — aqui a pergunta é só "quem produz o trabalho e como
 * trabalha". Dois momentos com ritmo deliberado — quieto (abertura) →
 * proximidade (declaração curta e esparsa + papel de pessoas como
 * evidência) — fechados por uma camada leve de método/tempo, sem nova
 * numeração de capítulo. A Home segue predominantemente branca aqui; a
 * Capa já é o campo preto da publicação. O laranja aparece apenas como
 * marca pontual (índice, papel de pessoas), nunca como massa.
 */
export function PeopleHistoryMovement({
  id,
  index,
  label,
  people,
  originStatement,
  originContinuation,
  proximityLines,
  methodNotes,
}: PeopleHistoryMovementProps) {
  return (
    <section id={id} className="pt-12 pb-20 md:pt-16 md:pb-28">
      {/* Abertura — quieto, sem depender de pessoas cadastradas */}
      <div className="shell">
        <ThreadRule index={index} label={label} />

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
          é inventado aqui.

          As duas linhas usam a mesma grade de 12 colunas (editorial-grid)
          e o mesmo deslocamento assimétrico que PeopleRail usa para o
          segundo retrato (col-start-8/mt) — não por acaso: sem pessoas
          cadastradas, essa composição decidida é o que ocupa a largura
          da coluna direita, em vez de deixá-la simplesmente vazia. Não é
          conteúdo inventado, é a mesma frase real, só composta para
          preencher o registro com intenção. */}
      <div className="shell mt-16 md:mt-20">
        <div className="editorial-grid items-start">
          <Reveal className="col-span-4 md:col-span-6 lg:col-span-7">
            <p className="display-lg">{proximityLines[0]}</p>
          </Reveal>
          <Reveal
            delay={90}
            className="col-span-4 md:col-span-6 lg:col-span-5 lg:col-start-8 lg:mt-10"
          >
            <p className="display-lg">{proximityLines[1]}</p>
          </Reveal>
        </div>

        {people.length > 0 ? (
          <div className="mt-16 md:mt-20">
            <PeopleRail people={people} />
          </div>
        ) : null}

        {/* MÉTODO — traços quietos, não um capítulo de arquivo à parte. */}
        <div className={cn("editorial-grid gap-y-6 mt-16", people.length > 0 && "md:mt-20")}>
          {methodNotes.map((note, i) => (
            <Reveal
              key={note.label}
              delay={i * 60}
              className="col-span-4 md:col-span-3 lg:col-span-3 border-t border-rule pt-4"
            >
              <p className="meta">{note.label}</p>
              <p className="body-text mt-2 text-muted-foreground">{note.value}</p>
            </Reveal>
          ))}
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
