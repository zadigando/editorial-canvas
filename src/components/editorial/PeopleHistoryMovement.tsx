import type { ReactNode } from "react";
import type { Person } from "@/cms/types";
import { Link } from "@tanstack/react-router";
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

  /** Convite para o destino institucional mais profundo (`/quem-somos`).
   * Opcional para não quebrar outros usos futuros deste componente sem
   * essa rota. */
  cta?: { label: string; to: string };

  /**
   * Ocupa exatamente o lugar de PeopleRail quando `people` está vazio —
   * ensaio visual do que uma foto real de equipe vai assumir ali, não um
   * card genérico à parte. Decisão de mostrar ou não (dev/apresentação)
   * é do chamador (ver showPresentationPreview em routes/index.tsx);
   * este componente só decide ENTRE pessoas reais e este placeholder,
   * nunca ambiente.
   */
  placeholder?: ReactNode;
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
  cta,
  placeholder,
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

      {/* PROXIMIDADE — declaração curta, não outra Capa: duas linhas
          tratadas como duas afirmações separadas (cada uma com seu
          próprio traço laranja de ênfase), não um único parágrafo com
          quebra de linha — a âncora visual do capítulo. Sem cadastro
          aprovado, o placeholder de imagem senta ao lado da declaração
          (não abaixo): a composição fica equilibrada em vez de deixar um
          vazio branco à direita. PeopleRail continua entrando abaixo,
          largura cheia, quando houver material real aprovado — este
          rearranjo não mexe nesse caminho. */}
      <div className="shell mt-16 md:mt-20">
        <div className="editorial-grid">
          <Reveal className="col-span-4 md:col-span-6 lg:col-span-6">
            <div className="space-y-4">
              {proximityLines.map((line) => (
                <p key={line} className="flex items-start gap-3 display-lg leading-[1.05]">
                  <span aria-hidden className="mt-[0.3em] h-[0.65em] w-1 shrink-0 bg-brand" />
                  {line}
                </p>
              ))}
            </div>
          </Reveal>

          {people.length === 0 && placeholder ? (
            <Reveal
              className="col-span-4 mt-10 md:col-span-6 md:mt-12 lg:col-span-5 lg:col-start-8 lg:mt-0"
              delay={100}
            >
              {placeholder}
            </Reveal>
          ) : null}
        </div>

        {people.length > 0 ? (
          <div className="mt-16 md:mt-20">
            <PeopleRail people={people} />
          </div>
        ) : null}

        {/* MÉTODO — traços quietos, não um capítulo de arquivo à parte. */}
        <div
          className={cn(
            "editorial-grid gap-y-6 mt-16",
            (people.length > 0 || placeholder) && "md:mt-20",
          )}
        >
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

        {cta ? (
          <Reveal className="mt-10 md:mt-12">
            <Link
              to={cta.to}
              className="group inline-flex items-baseline gap-2 font-sans text-[0.9375rem] font-bold tracking-[-0.005em] text-foreground transition-colors hover:text-brand-accent"
            >
              {cta.label}
              <span
                aria-hidden
                className="text-brand transition-transform duration-300 group-hover:translate-x-1"
              >
                →
              </span>
            </Link>
          </Reveal>
        ) : null}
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
