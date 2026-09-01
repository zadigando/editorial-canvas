import type { CaseStudy, RichBlock } from "@/cms/types";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";

/**
 * DIVULGAÇÃO DE RESULTADOS.
 * `metrics`/`results` já existem no modelo de CaseStudy, mas hoje não há
 * rota de detalhe para exibi-los — sem isto, seriam dado morto. Expande
 * in-place (clique, não hover, por acessibilidade) usando o Collapsible
 * do Radix já instalado. Se o case não tem nada para mostrar, não existe
 * gatilho algum.
 */
export function CaseResultsDisclosure({
  metrics,
  results,
}: {
  metrics?: CaseStudy["metrics"];
  results?: CaseStudy["results"];
}) {
  if ((!metrics || metrics.length === 0) && (!results || results.length === 0)) {
    return null;
  }

  return (
    <Collapsible className="mt-6 border-t border-rule pt-4">
      <CollapsibleTrigger className="group meta flex items-center gap-2 text-foreground">
        <span className="group-data-[state=open]:hidden">+ Resultados</span>
        <span className="hidden group-data-[state=open]:inline">− Resultados</span>
      </CollapsibleTrigger>
      <CollapsibleContent className="thread-disclosure data-[state=closed]:animate-collapsible-up data-[state=open]:animate-collapsible-down">
        <div className="mt-5 space-y-6">
          {metrics && metrics.length > 0 ? (
            <dl className="flex flex-wrap gap-x-8 gap-y-4">
              {metrics.map((metric) => (
                <div key={metric.label}>
                  <dt className="meta">{metric.label}</dt>
                  <dd className="display-md mt-1">{metric.value}</dd>
                </div>
              ))}
            </dl>
          ) : null}
          {results?.map((block, index) => (
            <ResultBlock key={index} block={block} />
          ))}
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}

/**
 * Renderiza só os tipos de bloco cabíveis num resumo de resultados —
 * não é um renderizador genérico de RichContent (isso é trabalho futuro
 * de página de detalhe). Blocos de imagem/galeria/vídeo/embed são
 * propositalmente ignorados: esta divulgação é sempre texto-primeiro.
 */
function ResultBlock({ block }: { block: RichBlock }) {
  switch (block.type) {
    case "paragraph":
      return <p className="body-text text-muted-foreground">{block.text}</p>;
    case "heading":
      return <h4 className="meta">{block.text}</h4>;
    case "list":
      return block.ordered ? (
        <ol className="body-text list-decimal space-y-1 pl-5 text-muted-foreground">
          {block.items.map((item, index) => (
            <li key={index}>{item}</li>
          ))}
        </ol>
      ) : (
        <ul className="body-text list-disc space-y-1 pl-5 text-muted-foreground">
          {block.items.map((item, index) => (
            <li key={index}>{item}</li>
          ))}
        </ul>
      );
    case "quote":
    case "pullquote":
      return (
        <blockquote className="lede border-l-2 border-rule pl-4 italic">
          {block.text}
          {block.attribution ? (
            <footer className="meta mt-2 not-italic">{block.attribution}</footer>
          ) : null}
        </blockquote>
      );
    default:
      return null;
  }
}
