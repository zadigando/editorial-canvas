import type { Person } from "@/cms/types";
import { NarrativeSection } from "./NarrativeSection";
import { SampleTag } from "./SampleNotice";

/**
 * PESSOAS — oculta por completo quando o provider não retorna ninguém.
 * Nenhum nome, retrato ou depoimento é inventado para preencher espaço.
 */
export function PeopleSection({
  people,
  index,
  label,
}: {
  people: Person[];
  index: string;
  label: string;
}) {
  if (people.length === 0) return null;

  return (
    <NarrativeSection
      index={index}
      label={label}
      title="Quem escreve"
      width="full"
      aside={null}
    >
      <div className="editorial-grid">
        {people.map((person) => (
          <article key={person.id} className="col-span-4 md:col-span-3 lg:col-span-3">
            <div className="thread-hover border-t border-rule pt-4">
              {person.portrait ? (
                <img
                  src={person.portrait.src}
                  alt={person.portrait.alt}
                  loading="lazy"
                  className="aspect-[3/4] w-full object-cover"
                />
              ) : null}
              <p className="meta mt-4">{person.role}</p>
              <h3 className="lede mt-2 font-normal">{person.name}</h3>
              {person.shortBio ? (
                <p className="body-text mt-3 text-muted-foreground">{person.shortBio}</p>
              ) : null}
              <div className="mt-4">
                <SampleTag show={person.isSampleContent} />
              </div>
            </div>
          </article>
        ))}
      </div>
    </NarrativeSection>
  );
}
