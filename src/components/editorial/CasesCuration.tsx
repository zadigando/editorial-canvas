import { ThreadRule } from "./EditorialThread";
import { Reveal } from "./Reveal";

/** Provisional review composition; no case records or results are implied. */
export function CasesCuration() {
  return (
    <section
      id="cases-selecionados"
      aria-labelledby="cases-curation-title"
      className="shell py-10 md:py-14"
    >
      <ThreadRule index="04" label="Cases selecionados" />
      <div className="editorial-grid mt-8 md:mt-10">
        <Reveal className="col-span-4 md:col-span-3 lg:col-span-7">
          <h2 id="cases-curation-title" className="display-md max-w-2xl">
            Uma seleção de trabalhos da MM Editorial está em curadoria.
          </h2>
        </Reveal>
        <Reveal className="col-span-4 md:col-span-3 lg:col-span-4 lg:col-start-9">
          <p className="meta mb-4 text-muted-foreground">Em cada case</p>
          <dl className="space-y-4">
            {[
              ["Contexto", "O desafio e o escopo do trabalho."],
              ["Atuação da MM Editorial", "O que foi feito e como."],
              ["Evidências", "Entregas e resultados documentados."],
            ].map(([label, description]) => (
              <div key={label} className="border-t border-rule pt-3">
                <dt className="meta text-brand-accent">{label}</dt>
                <dd className="body-text mt-1 text-muted-foreground">{description}</dd>
              </div>
            ))}
          </dl>
        </Reveal>
      </div>
    </section>
  );
}
