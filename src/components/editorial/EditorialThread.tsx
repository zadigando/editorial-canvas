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

/** Régua horizontal com marcação de capítulo. */
export function ThreadRule({ label, index, className }: ThreadRuleProps) {
  return (
    <div className={cn("flex items-baseline gap-4 border-t border-rule pt-3", className)}>
      {index ? <span className="meta text-foreground">{index}</span> : null}
      {label ? <span className="meta">{label}</span> : null}
      <span aria-hidden className="ml-auto h-px flex-1 self-center bg-rule" />
    </div>
  );
}

/** Segmento vertical do fio, usado entre capítulos. */
export function ThreadSpine({ className }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={cn("mx-auto block h-16 w-px bg-rule md:h-24", className)}
    />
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
