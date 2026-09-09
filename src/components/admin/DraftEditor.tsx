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
import { BodyEditor } from "./BodyEditor";
import { documentText } from "../../admin/body/document";
import { previewAddress } from "../../admin/preview";

const conflictMessage =
  "Este conteúdo foi alterado em outro lugar desde que você o abriu. Suas alterações estão preservadas nesta tela.";
const saveFailure = "Não foi possível salvar. Suas alterações continuam nesta tela.";

export function DraftEditor({ initial, filters }: { initial: DraftView; filters: ContentFilters }) {
  const [saved, setSaved] = useState(initial);
  const [title, setTitle] = useState(initial.title);
  const [summary, setSummary] = useState(initial.summary);
  const [document, setDocument] = useState(initial.document);
  const [bodyInitial, setBodyInitial] = useState(initial.document);
  const [byline, setByline] = useState(initial.byline);
  const [previewLink, setPreviewLink] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [conflict, setConflict] = useState(false);
  const [reloadConfirm, setReloadConfirm] = useState(false);
  const [copyOpen, setCopyOpen] = useState(false);
  const [copyFeedback, setCopyFeedback] = useState("");
  const inFlight = useRef(false);
  const dirty =
    title !== saved.title ||
    summary !== saved.summary ||
    JSON.stringify(document) !== JSON.stringify(saved.document) ||
    JSON.stringify(byline) !== JSON.stringify(saved.byline);
  const blocker = useBlocker({
    shouldBlockFn: () => dirty || busy,
    enableBeforeUnload: dirty || busy,
    withResolver: true,
  });

  async function save(): Promise<DraftView | null> {
    if (inFlight.current || conflict) return null;
    if (!dirty) return saved;
    if (!title.trim()) {
      setError("Informe um título antes de salvar.");
      return null;
    }
    if (byline && byline.kind !== "none" && !byline.name.trim()) {
      setError("Informe o nome da assinatura ou escolha Sem assinatura.");
      return null;
    }
    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      const result = await saveAdminDraft({
        data: { id: saved.id, expectedVersion: saved.version, title, summary, document, byline },
      });
      if (!result.ok) {
        setError(
          `${saveFailure} ${result.error.code === "unavailable" ? "Tente novamente em instantes." : result.error.message}`,
        );
        return null;
      }
      if (!result.data.saved) {
        setConflict(true);
        return null;
      }
      setSaved(result.data.draft);
      setTitle(result.data.draft.title);
      setSummary(result.data.draft.summary);
      setDocument(result.data.draft.document);
      setByline(result.data.draft.byline);
      return result.data.draft;
    } catch {
      setError(saveFailure);
      return null;
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }
  async function preview() {
    // Reserve the tab during the user gesture; never send browser-only body data
    // to a preview route. If saving fails, keep all edits and close the blank tab.
    const tab = window.open("about:blank", "_blank");
    if (tab) {
      tab.opener = null;
      tab.document.title = "Preparando prévia…";
      tab.document.body.textContent = "Preparando a prévia do conteúdo salvo…";
    }
    const draft = await save();
    if (!draft) {
      tab?.close();
      return;
    }
    const address = previewAddress(draft.id, draft.version);
    if (tab) tab.location.replace(address);
    else setPreviewLink(address);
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
      setDocument(result.data.document);
      setBodyInitial(result.data.document);
      setByline(result.data.byline);
      setConflict(false);
    } catch {
      setError("Não foi possível recarregar. Suas alterações continuam nesta tela.");
    } finally {
      inFlight.current = false;
      setBusy(false);
      setReloadConfirm(false);
    }
  }
  const ownChanges = `Título\n${title}\n\nResumo\n${summary}\n\nCorpo\n${documentText(document)}\n\nAssinatura\n${byline && byline.kind !== "none" ? byline.name : "Sem assinatura"}`;
  async function copy() {
    setCopyOpen(true);
    setCopyFeedback(
      "Selecione e copie o texto abaixo. Esta cópia inclui descrições e legendas, sem a formatação do artigo.",
    );
    try {
      await navigator.clipboard.writeText(ownChanges);
      setCopyFeedback(
        "Texto, descrições e legendas copiados, sem formatação. Guarde a cópia antes de recarregar.",
      );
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
      <div className="sticky top-0 z-20 mb-8 flex flex-wrap items-center justify-between gap-4 border-b border-rule bg-background py-4">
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
          <AdminButton disabled={busy || conflict} onClick={() => void preview()}>
            {dirty ? "Salvar e pré-visualizar" : "Pré-visualizar"}
          </AdminButton>
        </div>
      </div>
      {previewLink && (
        <p role="status" className="mb-5 text-sm">
          A nova aba foi bloqueada pelo navegador.{" "}
          <a href={previewLink} target="_blank" rel="noopener noreferrer" className="underline">
            Abrir prévia salva
          </a>
        </p>
      )}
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
        <div className="mt-8">
          <BodyEditor initial={bodyInitial} disabled={busy} onChange={setDocument} />
          <details className="mt-8 border-y border-rule py-4">
            <summary className="cursor-pointer text-sm font-semibold">Assinatura</summary>
            <p className="mb-4 mt-3 text-sm text-muted-foreground">
              Nome exibido no artigo. A conta usada para acessar o CMS não define a autoria.
            </p>
            <div className="flex flex-wrap gap-4">
              <label className="text-sm">
                Tipo de assinatura
                <select
                  aria-label="Tipo de assinatura"
                  value={byline?.kind ?? "unset"}
                  disabled={busy}
                  className="mt-2 block min-h-10 max-w-full border border-rule bg-background px-3"
                  onChange={(event) =>
                    setByline(
                      event.target.value === "unset"
                        ? null
                        : event.target.value === "none"
                          ? { kind: "none" }
                          : {
                              kind: event.target.value as "person" | "institution",
                              name: byline && byline.kind !== "none" ? byline.name : "",
                            },
                    )
                  }
                >
                  <option value="unset">Não definida</option>
                  <option value="none">Sem assinatura</option>
                  <option value="person">Pessoa</option>
                  <option value="institution">Instituição</option>
                </select>
              </label>
              {byline && byline.kind !== "none" && (
                <label className="min-w-0 flex-1 text-sm">
                  Nome da assinatura
                  <input
                    aria-label="Nome da assinatura"
                    value={byline.name}
                    disabled={busy}
                    onChange={(event) => setByline({ ...byline, name: event.target.value })}
                    className="mt-2 block min-h-10 w-full border border-rule bg-background px-3"
                  />
                </label>
              )}
            </div>
          </details>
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
