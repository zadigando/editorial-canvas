import { useState } from "react";
import { saveAdminHomeCaseCuration } from "../../admin/case-functions";
import type { HomeCaseCurationView } from "../../admin/case-contracts";
import { AdminButton } from "./common";

/**
 * "Cases selecionados na Home" — curadoria explícita e persistente,
 * separada da publicação do case em si (ver persistence/home-case-
 * curation.ts). Nenhum preenchimento automático: o que aparece aqui é
 * exatamente o que o editor escolheu, na ordem escolhida.
 *
 * Controles simples e robustos (select/adicionar, Subir/Descer/Remover,
 * um "Salvar seleção" explícito) em vez de arrastar-e-soltar — não existe
 * nenhuma dependência de drag-and-drop no projeto, e o pedido é
 * explicitamente para não adicionar uma só para isto.
 */
export function HomeCaseCurationPanel({ initial }: { initial: HomeCaseCurationView }) {
  const [view, setView] = useState(initial);
  const [selected, setSelected] = useState(initial.selected);
  const [addId, setAddId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  const dirty =
    selected.length !== view.selected.length ||
    selected.some((item, index) => item.id !== view.selected[index]?.id);
  const availableToAdd = view.eligible.filter(
    (option) => !selected.some((item) => item.id === option.id),
  );

  function add() {
    if (!addId || selected.length >= view.max) return;
    const option = view.eligible.find((item) => item.id === addId);
    if (!option) return;
    setSaved(false);
    setSelected((current) => [...current, { ...option, available: true }]);
    setAddId("");
  }
  function remove(id: string) {
    setSaved(false);
    setSelected((current) => current.filter((item) => item.id !== id));
  }
  function move(index: number, direction: -1 | 1) {
    const target = index + direction;
    if (target < 0 || target >= selected.length) return;
    setSaved(false);
    setSelected((current) => {
      const next = [...current];
      [next[index], next[target]] = [next[target]!, next[index]!];
      return next;
    });
  }
  async function save() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await saveAdminHomeCaseCuration({
        data: { items: selected.map((item) => item.id), expectedVersion: view.version },
      });
      if (!result.ok) return setError(result.error.message);
      if (!result.data.saved) {
        setError(
          result.data.reason === "conflict"
            ? "Esta seleção foi alterada em outro lugar. Recarregue a página antes de continuar."
            : "Um dos cases selecionados não existe ou não está publicado. Remova-o e tente novamente.",
        );
        return;
      }
      setView(result.data.curation);
      setSelected(result.data.curation.selected);
      setSaved(true);
    } catch {
      setError("Não foi possível salvar a seleção.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="home-case-curation-title" className="mt-12 border-t border-rule pt-8">
      <h2 id="home-case-curation-title" className="font-display text-2xl">
        Cases selecionados na Home
      </h2>
      <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
        Escolha até {view.max} cases publicados para a seção "Cases selecionados" da Home, e a ordem
        em que aparecem. Nenhum outro case entra automaticamente.
      </p>

      {selected.length ? (
        <ol className="mt-6 divide-y divide-rule border-y border-rule">
          {selected.map((item, index) => (
            <li key={item.id} className="flex flex-wrap items-center gap-3 py-3">
              <span className="w-6 shrink-0 text-sm text-muted-foreground">
                {String(index + 1).padStart(2, "0")}
              </span>
              <span className="flex-1 text-sm font-medium">
                {item.title}
                {item.year ? <span className="text-muted-foreground"> · {item.year}</span> : null}
                {!item.available ? (
                  <span className="ml-2 text-xs text-brand-accent">(retirado de publicação)</span>
                ) : null}
              </span>
              <div className="flex shrink-0 gap-2">
                <AdminButton
                  type="button"
                  disabled={busy || index === 0}
                  onClick={() => move(index, -1)}
                  aria-label={`Subir ${item.title}`}
                >
                  Subir
                </AdminButton>
                <AdminButton
                  type="button"
                  disabled={busy || index === selected.length - 1}
                  onClick={() => move(index, 1)}
                  aria-label={`Descer ${item.title}`}
                >
                  Descer
                </AdminButton>
                <AdminButton
                  type="button"
                  disabled={busy}
                  onClick={() => remove(item.id)}
                  aria-label={`Remover ${item.title}`}
                >
                  Remover
                </AdminButton>
              </div>
            </li>
          ))}
        </ol>
      ) : (
        <p className="mt-6 border-y border-rule py-6 text-sm text-muted-foreground">
          Nenhum case selecionado — a seção "Cases selecionados" não aparece na Home.
        </p>
      )}

      {selected.length < view.max ? (
        <div className="mt-6">
          <label htmlFor="home-case-add" className="text-sm">
            Adicionar case publicado
          </label>
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <select
              id="home-case-add"
              value={addId}
              disabled={busy || !availableToAdd.length}
              onChange={(event) => setAddId(event.target.value)}
              className="min-h-11 min-w-64 border border-rule px-3"
            >
              <option value="">
                {availableToAdd.length ? "Selecione um case" : "Nenhum case publicado disponível"}
              </option>
              {availableToAdd.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.title}
                  {option.year ? ` · ${option.year}` : ""}
                </option>
              ))}
            </select>
            <AdminButton type="button" disabled={busy || !addId} onClick={add}>
              Adicionar
            </AdminButton>
          </div>
        </div>
      ) : null}

      {error ? (
        <p role="alert" className="mt-4 text-sm text-destructive">
          {error}
        </p>
      ) : null}
      {saved && !dirty && !error ? (
        <p role="status" className="mt-4 text-sm text-muted-foreground">
          Seleção salva.
        </p>
      ) : null}

      <div className="mt-6">
        <AdminButton primary disabled={busy || !dirty} onClick={() => void save()}>
          {busy ? "Salvando…" : "Salvar seleção"}
        </AdminButton>
      </div>
    </section>
  );
}
