import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useBlocker, useNavigate } from "@tanstack/react-router";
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
import {
  openAdminDraft,
  saveAdminDraft,
  publishAdminDraft,
  withdrawAdminDraft,
} from "../../admin/functions";
import { kindLabels, type ContentFilters, type DraftView } from "../../admin/contracts";
import { BodyEditor } from "./BodyEditor";
import { CoverEditor } from "./CoverEditor";
import { documentText } from "../../admin/body/document";
import { previewAddress } from "../../admin/preview";
import { reconcileMediaReview, type MediaReviewChoice } from "../../admin/media";
import { occurrenceLabel } from "../../admin/event-format";
import { TrashAction } from "./TrashAction";

const conflictMessage =
  "Este conteúdo foi alterado em outro lugar desde que você o abriu. Suas alterações estão preservadas nesta tela.";
const saveFailure = "Não foi possível salvar. Suas alterações continuam nesta tela.";

export function DraftEditor({ initial, filters }: { initial: DraftView; filters: ContentFilters }) {
  const navigate = useNavigate();
  const [saved, setSaved] = useState(initial);
  const [title, setTitle] = useState(initial.title);
  const [summary, setSummary] = useState(initial.summary);
  const [document, setDocument] = useState(initial.document);
  const [bodyInitial, setBodyInitial] = useState(initial.document);
  const [byline, setByline] = useState(initial.byline);
  const [cover, setCover] = useState(initial.cover);
  const [editorialDate, setEditorialDate] = useState(initial.editorialDate);
  const [caseIds, setCaseIds] = useState(initial.caseIds);
  const [caseToAdd, setCaseToAdd] = useState("");
  const [eventIds, setEventIds] = useState(initial.eventIds);
  const [eventToAdd, setEventToAdd] = useState("");
  const [mediaReview, setMediaReview] = useState<MediaReviewChoice[]>(initial.mediaReview);
  const [previewLink, setPreviewLink] = useState("");
  const [lifecycleAction, setLifecycleAction] = useState<"publish" | "withdraw" | null>(null);
  const [lifecycleBusy, setLifecycleBusy] = useState(false);
  const [feedback, setFeedback] = useState("");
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
    JSON.stringify(byline) !== JSON.stringify(saved.byline) ||
    JSON.stringify(cover) !== JSON.stringify(saved.cover) ||
    editorialDate !== saved.editorialDate ||
    JSON.stringify(caseIds) !== JSON.stringify(saved.caseIds) ||
    JSON.stringify(eventIds) !== JSON.stringify(saved.eventIds) ||
    JSON.stringify(mediaReview) !== JSON.stringify(saved.mediaReview);
  const blocker = useBlocker({
    shouldBlockFn: () => dirty || busy,
    enableBeforeUnload: dirty || busy,
    withResolver: true,
  });

  async function save(): Promise<DraftView | null> {
    if (inFlight.current || conflict) return null;
    if (!dirty) return saved;
    setFeedback("");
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
        data: {
          id: saved.id,
          expectedVersion: saved.version,
          title,
          summary,
          document,
          byline,
          cover,
          editorialDate,
          caseIds,
          eventIds,
          mediaReview: mediaReview.map(
            ({ target, mediaId, rightsConfirmed, accessibilityConfirmed }) => ({
              target,
              mediaId,
              rightsConfirmed,
              accessibilityConfirmed,
            }),
          ),
        },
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
      setCover(result.data.draft.cover);
      setEditorialDate(result.data.draft.editorialDate);
      setCaseIds(result.data.draft.caseIds);
      setEventIds(result.data.draft.eventIds);
      setMediaReview(result.data.draft.mediaReview);
      return result.data.draft;
    } catch {
      setError(saveFailure);
      return null;
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }
  async function applyLifecycle() {
    if (!lifecycleAction || dirty || inFlight.current || conflict) return;
    inFlight.current = true;
    setBusy(true);
    setLifecycleBusy(true);
    setError("");
    setFeedback("");
    try {
      const action = lifecycleAction === "publish" ? publishAdminDraft : withdrawAdminDraft;
      const result = await action({ data: { id: saved.id, expectedVersion: saved.version } });
      if (!result.ok) {
        setError(result.error.message);
        return;
      }
      if (!result.data.ok) {
        if (result.data.reason === "conflict") setConflict(true);
        else setError(result.data.message);
        return;
      }
      const current = await openAdminDraft({ data: { id: saved.id } });
      if (!current.ok) {
        setError(
          "A operação foi concluída, mas não foi possível atualizar esta tela. Recarregue para conferir a situação.",
        );
        return;
      }
      // Never advance our optimistic version to another editor's newly saved text.
      setSaved((previous) => ({
        ...previous,
        situation: current.data.situation,
        history: current.data.history ?? [],
        publicPath: current.data.publicPath ?? null,
      }));
      if (current.data.version !== saved.version) setConflict(true);
      setFeedback(
        lifecycleAction === "withdraw"
          ? "Conteúdo retirado do ar. O rascunho e o histórico foram preservados."
          : result.data.changed
            ? "Publicação concluída. A versão salva já está no site."
            : "O site já mostra esta versão salva.",
      );
    } catch {
      setError(
        "Não foi possível confirmar a operação. Recarregue para conferir a situação antes de tentar novamente; seu texto continua nesta tela.",
      );
    } finally {
      inFlight.current = false;
      setBusy(false);
      setLifecycleBusy(false);
      setLifecycleAction(null);
    }
  }
  const publicationLabel =
    saved.situation === "withdrawn"
      ? "Republicar"
      : saved.situation === "changes"
        ? "Publicar alterações"
        : "Publicar";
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
      setCover(result.data.cover);
      setEditorialDate(result.data.editorialDate);
      setCaseIds(result.data.caseIds);
      setEventIds(result.data.eventIds);
      setMediaReview(result.data.mediaReview);
      setConflict(false);
    } catch {
      setError("Não foi possível recarregar. Suas alterações continuam nesta tela.");
    } finally {
      inFlight.current = false;
      setBusy(false);
      setReloadConfirm(false);
    }
  }
  const selectedCases = caseIds.map((id) => saved.caseOptions.find((item) => item.id === id));
  const selectedEvents = eventIds.map((id) => saved.eventOptions.find((item) => item.id === id));
  const ownChanges = `Título\n${title}\n\nResumo\n${summary}\n\nCapa\n${cover?.alt ?? "Sem capa"}\n\nCases relacionados\n${selectedCases.map((item, index) => `${index + 1}. ${item?.title ?? "Case indisponível"}`).join("\n") || "Nenhum"}\n\nCorpo\n${documentText(document)}\n\nAssinatura\n${byline && byline.kind !== "none" ? byline.name : "Sem assinatura"}`;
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
    ? lifecycleBusy
      ? "Atualizando publicação…"
      : "Salvando…"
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
          {saved.situation !== "published" && (
            <AdminButton
              primary
              disabled={dirty || busy || conflict}
              onClick={() => setLifecycleAction("publish")}
            >
              {publicationLabel}
            </AdminButton>
          )}
          {(saved.situation === "published" || saved.situation === "changes") && (
            <AdminButton
              disabled={dirty || busy || conflict}
              onClick={() => setLifecycleAction("withdraw")}
            >
              Retirar do ar
            </AdminButton>
          )}
          <TrashAction
            placement="editor"
            entityType="article"
            id={saved.id}
            label={saved.title}
            situation={saved.situation}
            version={saved.version}
            disabled={dirty || busy || conflict}
            disabledMessage={dirty ? "Salve as alterações antes de excluir." : undefined}
            onChanged={() => navigate({ to: "/admin", search: filters, replace: true })}
            onReconcile={reload}
          />
        </div>
      </div>
      {dirty && (
        <p className="mb-4 text-sm text-muted-foreground">
          Salve as alterações antes de publicar ou retirar do ar.
        </p>
      )}
      {feedback && !dirty && (
        <p role="status" className="mb-5 border-l-2 border-brand pl-4 text-sm">
          {feedback}
        </p>
      )}
      {(saved.situation === "published" || saved.situation === "changes") && saved.publicPath && (
        <p className="mb-5 text-sm">
          <a
            href={saved.publicPath}
            target="_blank"
            rel="noopener noreferrer"
            className="underline"
          >
            Ver conteúdo no site
          </a>
        </p>
      )}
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
          <label htmlFor="draft-editorial-date" className="mb-3 block text-sm font-semibold">
            Data editorial <span className="font-normal text-muted-foreground">(opcional)</span>
          </label>
          <p className="mb-3 text-sm leading-relaxed text-muted-foreground">
            Data em que este conteúdo foi originalmente publicado ou divulgado — não é a data em que
            foi salvo neste CMS.
          </p>
          <input
            id="draft-editorial-date"
            type="date"
            value={editorialDate ?? ""}
            disabled={busy}
            onChange={(event) => setEditorialDate(event.target.value || null)}
            className="min-h-11 block w-full max-w-[220px] border border-rule bg-background px-3 text-sm"
          />
        </div>
        <div className="mt-8">
          <CoverEditor
            cover={cover}
            review={mediaReview.find((item) => item.target === "article.cover")}
            servingOrigin={saved.servingOrigin ?? ""}
            disabled={busy}
            onChange={(nextCover, seed) => {
              setCover(nextCover);
              setMediaReview((current) => reconcileMediaReview(document, nextCover, current, seed));
            }}
          />
          <BodyEditor
            initial={bodyInitial}
            disabled={busy}
            servingOrigin={saved.servingOrigin ?? ""}
            review={mediaReview}
            onChange={(nextDocument, seed) => {
              setDocument(nextDocument);
              setMediaReview((current) => reconcileMediaReview(nextDocument, cover, current, seed));
            }}
          />
          <section
            className="mt-8 border-y border-rule py-5"
            aria-labelledby="related-cases-editor-title"
          >
            <h2 id="related-cases-editor-title" className="text-sm font-semibold">
              Cases relacionados
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
              A ordem abaixo será preservada na publicação. Apenas Cases publicados podem ser
              adicionados.
            </p>
            <div className="mt-4 flex flex-col gap-3 sm:flex-row">
              <select
                aria-label="Selecionar Case relacionado"
                value={caseToAdd}
                disabled={busy}
                onChange={(event) => setCaseToAdd(event.target.value)}
                className="min-h-11 min-w-0 flex-1 border border-rule bg-background px-3 text-sm"
              >
                <option value="">Selecione um Case publicado</option>
                {saved.caseOptions
                  .filter((item) => item.available && !caseIds.includes(item.id))
                  .map((item) => (
                    <option key={item.id} value={item.id}>
                      {[item.title, item.year].filter(Boolean).join(" · ")}
                    </option>
                  ))}
              </select>
              <AdminButton
                type="button"
                disabled={busy || !caseToAdd || caseIds.includes(caseToAdd)}
                onClick={() => {
                  if (busy || !caseToAdd || caseIds.includes(caseToAdd)) return;
                  setCaseIds((current) => [...current, caseToAdd]);
                  setCaseToAdd("");
                }}
              >
                Adicionar Case
              </AdminButton>
            </div>
            {caseIds.length ? (
              <ol className="mt-5 space-y-3">
                {selectedCases.map((item, index) => (
                  <li
                    key={caseIds[index]}
                    className="flex items-start justify-between gap-4 border-t border-rule pt-3"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold">
                        {index + 1}. {item?.title ?? "Case indisponível"}
                      </p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {item?.available
                          ? [
                              item.organizations.find(
                                (organization) => organization.role === "operation-client",
                              )?.displayName,
                              item.year,
                            ]
                              .filter(Boolean)
                              .join(" · ") || "Publicado"
                          : "Indisponível ou retirado do ar — remova ou republique o Case antes de publicar este conteúdo."}
                      </p>
                    </div>
                    <AdminButton
                      type="button"
                      variant="ghost"
                      disabled={busy}
                      onClick={() => {
                        if (busy) return;
                        setCaseIds((current) => current.filter((id) => id !== caseIds[index]));
                      }}
                    >
                      Remover
                    </AdminButton>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="mt-5 text-sm text-muted-foreground">Nenhum Case relacionado.</p>
            )}
          </section>
          <section
            className="mt-8 border-y border-rule py-5"
            aria-labelledby="related-events-editor-title"
          >
            <h2 id="related-events-editor-title" className="text-sm font-semibold">
              Eventos relacionados
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
              Metadados opcionais. Não é necessário que o evento esteja publicado para ser
              selecionado.
            </p>
            <div className="mt-4 flex flex-col gap-3 sm:flex-row">
              <select
                aria-label="Selecionar Evento relacionado"
                value={eventToAdd}
                disabled={busy}
                onChange={(event) => setEventToAdd(event.target.value)}
                className="min-h-11 min-w-0 flex-1 border border-rule bg-background px-3 text-sm"
              >
                <option value="">Selecione um evento</option>
                {saved.eventOptions
                  .filter((item) => item.available && !eventIds.includes(item.id))
                  .map((item) => (
                    <option key={item.id} value={item.id}>
                      {[item.title, occurrenceLabel(item.occurrence), item.location]
                        .filter(Boolean)
                        .join(" · ")}
                    </option>
                  ))}
              </select>
              <AdminButton
                type="button"
                disabled={busy || !eventToAdd || eventIds.includes(eventToAdd)}
                onClick={() => {
                  if (busy || !eventToAdd || eventIds.includes(eventToAdd)) return;
                  setEventIds((current) => [...current, eventToAdd]);
                  setEventToAdd("");
                }}
              >
                Adicionar evento
              </AdminButton>
            </div>
            {eventIds.length ? (
              <ol className="mt-5 space-y-3">
                {selectedEvents.map((item, index) => (
                  <li
                    key={eventIds[index]}
                    className="flex items-start justify-between gap-4 border-t border-rule pt-3"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold">
                        {index + 1}. {item?.title ?? "Evento indisponível"}
                      </p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {item?.available
                          ? [occurrenceLabel(item.occurrence), item.location]
                              .filter(Boolean)
                              .join(" · ")
                          : "Indisponível ou removido — verifique antes de publicar este conteúdo."}
                      </p>
                    </div>
                    <AdminButton
                      type="button"
                      variant="ghost"
                      disabled={busy}
                      onClick={() => {
                        if (busy) return;
                        setEventIds((current) => current.filter((id) => id !== eventIds[index]));
                      }}
                    >
                      Remover
                    </AdminButton>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="mt-5 text-sm text-muted-foreground">Nenhum evento relacionado.</p>
            )}
          </section>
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
      <details className="mx-auto mb-10 max-w-[850px] border-y border-rule py-4">
        <summary className="cursor-pointer text-sm font-semibold">Histórico de publicação</summary>
        {!saved.history?.length ? (
          <p className="mt-4 text-sm text-muted-foreground">
            Este conteúdo ainda não foi publicado.
          </p>
        ) : (
          <ol className="mt-4 space-y-4 text-sm">
            {saved.history.map((item, index) => (
              <li key={index} className="flex flex-wrap gap-x-3 gap-y-1">
                <span className="font-semibold">
                  {item.action === "withdrawn"
                    ? "Retirado do ar"
                    : item.action === "republished"
                      ? "Republicado"
                      : item.action === "published"
                        ? "Publicado"
                        : "Publicação atualizada"}
                </span>
                {item.version && <span>Versão {item.version}</span>}
                <time dateTime={item.at}>{dateLabel(item.at)}</time>
                {item.current && <span className="font-semibold">No ar</span>}
              </li>
            ))}
          </ol>
        )}
      </details>
      <AlertDialog
        open={!!lifecycleAction}
        onOpenChange={(open) => {
          if (!open && !busy) setLifecycleAction(null);
        }}
      >
        <AlertDialogContent className="max-w-[min(560px,calc(100vw-32px))] rounded-none shadow-none sm:rounded-none">
          <AlertDialogHeader>
            <AlertDialogTitle>
              {lifecycleAction === "withdraw" ? "Retirar conteúdo do ar?" : `${publicationLabel}?`}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {lifecycleAction === "withdraw"
                ? "O conteúdo deixará de aparecer no site. O rascunho, as versões e o endereço serão preservados. Você poderá republicá-lo depois."
                : "A versão salva deste conteúdo ficará disponível para todos no site. Alterações futuras só entrarão no ar após uma nova publicação."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {lifecycleAction === "publish" && saved.publicPath && (
            <p className="break-all text-sm">Endereço: {saved.publicPath}</p>
          )}
          <div className="flex flex-wrap justify-end gap-3">
            <AdminButton disabled={busy} onClick={() => setLifecycleAction(null)}>
              Cancelar
            </AdminButton>
            <AdminButton primary disabled={busy} onClick={() => void applyLifecycle()}>
              {busy
                ? "Aguarde…"
                : lifecycleAction === "withdraw"
                  ? "Confirmar retirada"
                  : "Confirmar publicação"}
            </AdminButton>
          </div>
        </AlertDialogContent>
      </AlertDialog>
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
