import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useBlocker } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { Textarea } from "../ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "../ui/dialog";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
} from "../ui/alert-dialog";
import { AdminButton, Situation } from "./common";
import { dateLabel } from "../../admin/format";
import { openAdminDraft, saveAdminDraft } from "../../admin/functions";
import { kindLabels, type ContentFilters, type DraftView } from "../../admin/contracts";

const conflictMessage =
  "Este conteúdo foi alterado em outro lugar desde que você o abriu. Suas alterações estão preservadas nesta tela.";
const saveFailure = "Não foi possível salvar. Suas alterações continuam nesta tela.";

export function DraftEditor({ initial, filters }: { initial: DraftView; filters: ContentFilters }) {
  const [saved, setSaved] = useState(initial);
  const [title, setTitle] = useState(initial.title);
  const [summary, setSummary] = useState(initial.summary);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [conflict, setConflict] = useState(false);
  const [reloadConfirm, setReloadConfirm] = useState(false);
  const [copyOpen, setCopyOpen] = useState(false);
  const [copyFeedback, setCopyFeedback] = useState("");
  const inFlight = useRef(false);
  const dirty = title !== saved.title || summary !== saved.summary;
  const blocker = useBlocker({
    shouldBlockFn: () => dirty || busy,
    enableBeforeUnload: dirty || busy,
    withResolver: true,
  });

  async function save(): Promise<boolean> {
    if (inFlight.current || conflict) return false;
    if (!dirty) return true;
    if (!title.trim()) {
      setError("Informe um título antes de salvar.");
      return false;
    }
    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      const result = await saveAdminDraft({
        data: { id: saved.id, expectedVersion: saved.version, title, summary },
      });
      if (!result.ok) {
        setError(
          `${saveFailure} ${result.error.code === "unavailable" ? "Tente novamente em instantes." : result.error.message}`,
        );
        return false;
      }
      if (!result.data.saved) {
        setConflict(true);
        return false;
      }
      setSaved(result.data.draft);
      setTitle(result.data.draft.title);
      setSummary(result.data.draft.summary);
      return true;
    } catch {
      setError(saveFailure);
      return false;
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        void save();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  async function reload() {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      const result = await openAdminDraft({ data: { id: saved.id } });
      if (!result.ok) {
        setError(result.error.message);
        return;
      }
      setSaved(result.data);
      setTitle(result.data.title);
      setSummary(result.data.summary);
      setConflict(false);
    } catch {
      setError("Não foi possível recarregar. Suas alterações continuam nesta tela.");
    } finally {
      inFlight.current = false;
      setBusy(false);
      setReloadConfirm(false);
    }
  }
  const ownChanges = `Título\n${title}\n\nResumo\n${summary}`;
  async function copy() {
    setCopyOpen(true);
    setCopyFeedback("Selecione e copie o texto abaixo para guardar suas alterações.");
    try {
      await navigator.clipboard.writeText(ownChanges);
      setCopyFeedback("Alterações copiadas. Guarde o texto antes de recarregar.");
    } catch {
      /* Read-only text below remains available without clipboard permission. */
    }
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    void save();
  }
  const saveState = busy
    ? "Salvando…"
    : dirty
      ? "Alterações não salvas"
      : `Salvo às ${dateLabel(saved.savedAt, true)}`;

  return (
    <>
      <div className="mb-8 flex flex-wrap items-center justify-between gap-4 border-b border-rule pb-5">
        <Link
          to="/admin"
          search={filters}
          className="inline-flex items-center gap-2 text-sm hover:text-brand-accent"
        >
          <ArrowLeft className="size-4" aria-hidden /> Voltar para conteúdos
        </Link>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
          <Situation value={saved.situation} />
          <span role="status" aria-live="polite" className="text-sm text-muted-foreground">
            {saveState}
          </span>
          <AdminButton primary disabled={!dirty || busy || conflict} onClick={() => void save()}>
            Salvar
          </AdminButton>
        </div>
      </div>
      {conflict && (
        <section role="alert" className="mb-7 border-l-2 border-brand bg-surface px-5 py-4">
          <h2 className="mb-2 text-base font-semibold">Há uma versão mais recente</h2>
          <p className="max-w-3xl text-sm leading-relaxed">{conflictMessage}</p>
          <div className="mt-4 flex flex-wrap gap-3">
            <AdminButton onClick={() => setReloadConfirm(true)} disabled={busy}>
              Recarregar versão mais recente
            </AdminButton>
            <AdminButton onClick={() => void copy()}>Copiar minhas alterações</AdminButton>
          </div>
        </section>
      )}
      {error && (
        <p
          role="alert"
          className="mb-6 border-l-2 border-destructive pl-4 text-sm leading-relaxed text-destructive"
        >
          {error}
        </p>
      )}
      <form onSubmit={submit} className="mx-auto max-w-[850px] pb-12">
        <div className="mb-8 flex items-baseline justify-between gap-4">
          <h1 className="text-lg font-semibold">Editar conteúdo</h1>
          <span className="text-sm text-muted-foreground">{kindLabels[saved.kind]}</span>
        </div>
        <div className="mb-8">
          <label htmlFor="draft-title" className="mb-3 block text-sm font-semibold">
            Título
          </label>
          <Textarea
            id="draft-title"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            disabled={busy}
            maxLength={500}
            rows={2}
            className="min-h-28 resize-y rounded-none border-rule bg-background p-4 font-display text-2xl leading-snug shadow-none md:text-3xl"
            required
          />
        </div>
        <div>
          <label htmlFor="draft-summary" className="mb-3 block text-sm font-semibold">
            Resumo <span className="font-normal text-muted-foreground">(opcional)</span>
          </label>
          <Textarea
            id="draft-summary"
            value={summary}
            onChange={(event) => setSummary(event.target.value)}
            disabled={busy}
            maxLength={5000}
            rows={5}
            className="resize-y rounded-none border-rule bg-background p-4 text-base leading-relaxed shadow-none md:text-base"
          />
        </div>
        <p className="mt-5 text-sm text-muted-foreground">
          Salvar mantém suas alterações no rascunho. O conteúdo do site não é alterado.
        </p>
      </form>
      <AlertDialog
        open={blocker.status === "blocked"}
        onOpenChange={(open) => {
          if (!open && !busy) blocker.reset?.();
        }}
      >
        <AlertDialogContent className="max-w-[min(560px,calc(100vw-32px))] rounded-none shadow-none sm:rounded-none">
          <AlertDialogHeader>
            <AlertDialogTitle>Salvar antes de sair?</AlertDialogTitle>
            <AlertDialogDescription>
              Você tem alterações não salvas neste conteúdo.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {(error || conflict) && (
            <p role="alert" className="text-sm text-destructive">
              {conflict
                ? "Há uma versão mais recente. Continue editando para copiar suas alterações ou recarregar o conteúdo."
                : error}
            </p>
          )}
          <div className="flex flex-wrap gap-3">
            <AdminButton
              primary
              disabled={busy || conflict}
              onClick={async () => {
                if (await save()) blocker.proceed?.();
              }}
            >
              Salvar e sair
            </AdminButton>
            <AdminButton disabled={busy} onClick={() => blocker.reset?.()}>
              Continuar editando
            </AdminButton>
            <AdminButton variant="ghost" disabled={busy} onClick={() => blocker.proceed?.()}>
              Sair sem salvar
            </AdminButton>
          </div>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog open={reloadConfirm} onOpenChange={setReloadConfirm}>
        <AlertDialogContent className="max-w-[min(520px,calc(100vw-32px))] rounded-none shadow-none sm:rounded-none">
          <AlertDialogHeader>
            <AlertDialogTitle>Recarregar conteúdo?</AlertDialogTitle>
            <AlertDialogDescription>
              O texto desta tela será substituído pela versão salva mais recente. Copie suas
              alterações antes de continuar, se quiser guardá-las.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="flex flex-wrap justify-end gap-3">
            <AdminButton disabled={busy} onClick={() => setReloadConfirm(false)}>
              Continuar editando
            </AdminButton>
            <AdminButton primary disabled={busy} onClick={() => void reload()}>
              Recarregar
            </AdminButton>
          </div>
        </AlertDialogContent>
      </AlertDialog>
      <Dialog open={copyOpen} onOpenChange={setCopyOpen}>
        <DialogContent
          closeLabel="Fechar"
          className="max-w-[min(600px,calc(100vw-32px))] rounded-none shadow-none sm:rounded-none"
        >
          <DialogHeader>
            <DialogTitle>Minhas alterações</DialogTitle>
            <DialogDescription>{copyFeedback}</DialogDescription>
          </DialogHeader>
          <Textarea
            aria-label="Texto para copiar"
            value={ownChanges}
            readOnly
            rows={10}
            onFocus={(event) => event.target.select()}
            className="rounded-none shadow-none"
          />
        </DialogContent>
      </Dialog>
    </>
  );
}
