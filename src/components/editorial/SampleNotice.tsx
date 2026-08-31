/**
 * Marcação explícita de conteúdo de exemplo de desenvolvimento.
 * Conteúdo de exemplo nunca é servido em produção (ver providers/local.ts),
 * mas quando visível em desenvolvimento precisa estar claramente identificado.
 */
export function SampleTag({ show }: { show?: boolean | undefined }) {
  if (!show) return null;
  return (
    <span className="meta border border-rule px-2 py-1 text-foreground">
      Conteúdo de exemplo
    </span>
  );
}

export function EmptyModule({ note }: { note: string }) {
  if (!import.meta.env.DEV) return null;
  return (
    <p className="meta border border-dashed border-rule px-4 py-6">{note}</p>
  );
}
