import { ThreadRule } from "./EditorialThread";

type ChapterInProgressProps = {
  index: string;
  label: string;
  title: string;
};

/**
 * ESTADO TEMPORÁRIO DE ROTA INTERNA.
 *
 * Clientes/Cases/Eventos/Releases/Blog ainda não passaram pela própria
 * fase de redesenho — hoje, sem isso, cada rota ou renderia dado de
 * exemplo (título "Exemplo de estrutura de X", corpo "Este bloco existe
 * apenas para demonstrar...") ou, sem sample content visível, uma
 * página praticamente vazia (só título, sem nada abaixo). Nenhuma das
 * duas é apresentável: a primeira expõe linguagem interna de CMS: a
 * segunda lê como quebrada, não como intencional.
 *
 * Este componente substitui as duas por um único estado deliberado —
 * cabeçalho do site, rótulo de capítulo, título, uma frase editorial
 * curta, régua discreta, rodapé. Nada de dado do CMS aqui: a rota
 * continua registrada e navegável, só não carrega mais conteúdo de
 * exemplo enquanto aguarda sua própria fase de redesenho.
 */
export function ChapterInProgress({ index, label, title }: ChapterInProgressProps) {
  return (
    <main className="shell py-20 md:py-28">
      <ThreadRule index={index} label={label} />
      <h1 className="display-xl mt-8">{title}</h1>
      <p className="lede mt-8 max-w-xl text-muted-foreground">
        Este capítulo está em edição.
      </p>
      <span aria-hidden className="mt-16 block h-px w-24 bg-rule" />
    </main>
  );
}
