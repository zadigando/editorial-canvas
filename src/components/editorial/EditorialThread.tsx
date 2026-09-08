import { useInView } from "@/hooks/use-in-view";
import { cn } from "@/lib/utils";

/**
 * EDITORIAL THREAD — assinatura visual proprietária da MM.
 * Um fio que atravessa a publicação assumindo formas diferentes:
 * régua horizontal, coluna vertical, moldura, marcação de capítulo.
 * Nunca segue o cursor, nunca é decorativo em excesso.
 */

type ThreadRuleProps = {
  label?: string;
  index?: string;
  className?: string;
};

/**
 * Régua horizontal com marcação de capítulo.
 * A régua se desenha da esquerda para a direita ao entrar na viewport —
 * a segunda assinatura de movimento do site, distinta do fade do Reveal.
 */
export function ThreadRule({ label, index, className }: ThreadRuleProps) {
  const { ref, inView } = useInView<HTMLDivElement>();

  return (
    <div ref={ref} className={cn("flex items-baseline gap-4 border-t border-rule pt-3", className)}>
      {index ? (
        <span className="chapter-marker chapter-number shrink-0 text-brand-accent">{index}</span>
      ) : null}
      {label ? <span className={index ? "chapter-marker" : "meta-lg"}>{label}</span> : null}
      <span
        aria-hidden
        className={cn(
          "thread-rule-line ml-auto h-px flex-1 self-center bg-rule",
          inView && "thread-rule-line-in",
        )}
      />
    </div>
  );
}

/** Segmento vertical do fio, usado entre capítulos — com um nó laranja discreto. */
export function ThreadSpine({ className }: { className?: string }) {
  return (
    <span aria-hidden className={cn("relative mx-auto block h-16 w-px bg-rule md:h-24", className)}>
      <span className="absolute left-1/2 top-1/2 h-3 w-px -translate-x-1/2 -translate-y-1/2 bg-brand" />
    </span>
  );
}

/** Moldura editorial — o fio como quadro em torno de uma mídia. */
export function ThreadFrame({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("relative border border-rule", className)}>
      <span aria-hidden className="absolute -top-px left-0 h-px w-16 bg-foreground" />
      <span aria-hidden className="absolute -bottom-px right-0 h-px w-16 bg-foreground" />
      {children}
    </div>
  );
}
