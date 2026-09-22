import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useBlocker, useNavigate } from "@tanstack/react-router";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogHeader,
  AlertDialogTitle,
} from "../ui/alert-dialog";
import { Textarea } from "../ui/textarea";
import { AdminButton, Situation } from "./common";
import { BodyEditor } from "./BodyEditor";
import { CoverEditor } from "./CoverEditor";
import type { CaseDraftView } from "../../admin/case-contracts";
import {
  openAdminCase,
  publishAdminCase,
  saveAdminCase,
  withdrawAdminCase,
} from "../../admin/case-functions";
import { dateLabel } from "../../admin/format";
import { defaultFilters } from "../../admin/contracts";
import { occurrenceLabel } from "../../admin/event-format";
import { TrashAction } from "./TrashAction";
import { reconcileMediaReview, type MediaReviewChoice } from "../../admin/media";

export function CaseEditor({ initial }: { initial: CaseDraftView }) {
  const navigate = useNavigate();
  const [saved, setSaved] = useState(initial);
  const [title, setTitle] = useState(initial.title);
  const [summary, setSummary] = useState(initial.summary);
  const [slug, setSlug] = useState(initial.slug);
  const [year, setYear] = useState(initial.year);
  const [primaryOrganizationId, setPrimaryOrganizationId] = useState(
    initial.organizationRefs.find((item) => item.role === "operation-client")?.organizationId ?? "",
  );
  const [cover, setCover] = useState(initial.cover);
  const [document, setDocument] = useState(initial.document);
  const [bodyInitial, setBodyInitial] = useState(initial.document);
  const [eventIds, setEventIds] = useState(initial.eventIds);
  const [eventToAdd, setEventToAdd] = useState("");
  const [mediaReview, setMediaReview] = useState<MediaReviewChoice[]>(initial.mediaReview);
  const [busy, setBusy] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [error, setError] = useState("");
  const [feedback, setFeedback] = useState("");
  const [action, setAction] = useState<"publish" | "withdraw" | null>(null);
  const inFlight = useRef(false);
  const snapshot = {
    title,
    summary,
    slug,
    year,
    primaryOrganizationId,
    cover,
    document,
    eventIds,
    mediaReview,
  };
  const savedSnapshot = {
    title: saved.title,
    summary: saved.summary,
    slug: saved.slug,
    year: saved.year,
    primaryOrganizationId:
      saved.organizationRefs.find((item) => item.role === "operation-client")?.organizationId ?? "",
    cover: saved.cover,
    document: saved.document,
    eventIds: saved.eventIds,
    mediaReview: saved.mediaReview,
  };
  const dirty = JSON.stringify(snapshot) !== JSON.stringify(savedSnapshot);
  const blocker = useBlocker({
    shouldBlockFn: () => dirty || busy,
    enableBeforeUnload: dirty || busy,
    withResolver: true,
  });

  function applyServer(next: CaseDraftView) {
    setSaved(next);
    setTitle(next.title);
    setSummary(next.summary);
    setSlug(next.slug);
    setYear(next.year);
    setPrimaryOrganizationId(
      next.organizationRefs.find((item) => item.role === "operation-client")?.organizationId ?? "",
    );
    setCover(next.cover);
    setDocument(next.document);
    setEventIds(next.eventIds);
    setMediaReview(next.mediaReview);
    setBodyInitial(next.document);
    setConflict(false);
  }
  async function save() {
    if (inFlight.current || conflict) return null;
    if (!dirty) return saved;
    if (!title.trim()) {
      setError("Informe o título do case.");
      return null;
    }
    inFlight.current = true;
    setBusy(true);
    setError("");
    setFeedback("");
    try {
      const result = await saveAdminCase({
        data: {
          id: saved.id,
          expectedVersion: saved.version,
          title,
          summary,
          slug,
          year,
          primaryOrganizationId: primaryOrganizationId || null,
          cover,
          document,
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
        setError(result.error.message);
        return null;
      }
      if (!result.data.saved) {
        setConflict(true);
        return null;
      }
      applyServer(result.data.draft);
      return result.data.draft;
    } catch {
      setError("Não foi possível salvar. Suas alterações continuam nesta tela.");
      return null;
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }
  async function preview() {
    const tab = window.open("about:blank", "_blank");
    if (tab) {
      tab.opener = null;
      tab.document.body.textContent = "Preparando a prévia salva…";
    }
    const draft = await save();
    if (!draft) return tab?.close();
    const href = `/admin/previa-case/${encodeURIComponent(draft.id)}?version=${draft.version}`;
    if (tab) tab.location.replace(href);
    else window.open(href, "_blank", "noopener");
  }
  async function lifecycle() {
    if (!action || dirty || busy || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      const fn = action === "publish" ? publishAdminCase : withdrawAdminCase;
      const result = await fn({ data: { id: saved.id, expectedVersion: saved.version } });
      if (!result.ok) return setError(result.error.message);
      if (!result.data.ok) {
        if (result.data.reason === "conflict") setConflict(true);
        else setError(result.data.message);
        return;
      }
      const reopened = await openAdminCase({ data: { id: saved.id } });
      if (!reopened.ok) return setError("A operação terminou. Recarregue para confirmar.");
      applyServer(reopened.data);
      setFeedback(
        action === "withdraw"
          ? "Case retirado do ar; rascunho e histórico foram preservados."
          : result.data.changed
            ? "Case publicado no site."
            : "O site já mostra esta versão.",
      );
    } catch {
      setError("Não foi possível concluir a operação.");
    } finally {
      inFlight.current = false;
      setBusy(false);
      setAction(null);
    }
  }
  async function reload() {
    if (busy) return;
    setBusy(true);
    try {
      const result = await openAdminCase({ data: { id: saved.id } });
      if (result.ok) applyServer(result.data);
      else setError(result.error.message);
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    const listener = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        void save();
      }
    };
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  });
  const publicationLabel =
    saved.situation === "withdrawn"
      ? "Republicar"
      : saved.situation === "changes"
        ? "Publicar alterações"
        : "Publicar";
  const submit = (event: FormEvent) => {
    event.preventDefault();
    void save();
  };
  const hasPrimaryOrganization = saved.organizationRefs.some(
    (item) => item.role === "operation-client",
  );
  const publishWithoutOrganization = action === "publish" && !hasPrimaryOrganization;
  return (
    <>
      <div className="sticky top-0 z-20 mb-8 flex flex-wrap items-center justify-between gap-4 border-b border-rule bg-background py-4">
        <Link to="/admin/cases" search={defaultFilters} className="text-sm hover:text-brand-accent">
          ← Voltar para Cases
        </Link>
        <div className="flex flex-wrap items-center gap-4">
          <Situation value={saved.situation} />
          <span role="status" className="text-sm text-muted-foreground">
            {busy
              ? "Salvando…"
              : dirty
                ? "Alterações não salvas"
                : `Salvo às ${dateLabel(saved.savedAt, true)}`}
          </span>
          <AdminButton primary disabled={!dirty || busy || conflict} onClick={() => void save()}>
            Salvar
          </AdminButton>
          <AdminButton disabled={busy || conflict} onClick={() => void preview()}>
            {dirty ? "Salvar e pré-visualizar" : "Pré-visualizar"}
          </AdminButton>
          {saved.situation !== "published" ? (
            <AdminButton
              primary
              disabled={dirty || busy || conflict}
              onClick={() => setAction("publish")}
            >
              {publicationLabel}
            </AdminButton>
          ) : null}
          {saved.situation === "published" || saved.situation === "changes" ? (
            <AdminButton disabled={dirty || busy || conflict} onClick={() => setAction("withdraw")}>
              Retirar do ar
            </AdminButton>
          ) : null}
          <TrashAction
            placement="editor"
            entityType="case"
            id={saved.id}
            label={saved.title}
            situation={saved.situation}
            version={saved.version}
            disabled={dirty || busy || conflict}
            disabledMessage={dirty ? "Salve as alterações antes de excluir." : undefined}
            onChanged={() =>
              navigate({ to: "/admin/cases", search: defaultFilters, replace: true })
            }
            onReconcile={reload}
          />
        </div>
      </div>
      {feedback ? (
        <p role="status" className="mb-5 border-l-2 border-brand pl-4 text-sm">
          {feedback}
        </p>
      ) : null}
      {error ? (
        <p
          role="alert"
          className="mb-5 border-l-2 border-destructive pl-4 text-sm text-destructive"
        >
          {error}
        </p>
      ) : null}
      {conflict ? (
        <section role="alert" className="mb-6 bg-surface p-5">
          <h2 className="font-semibold">Há uma versão mais recente</h2>
          <p className="mt-2 text-sm">
            Suas alterações continuam nesta tela. Recarregue para editar a versão atual.
          </p>
          <AdminButton className="mt-4" disabled={busy} onClick={() => void reload()}>
            Recarregar versão mais recente
          </AdminButton>
        </section>
      ) : null}
      <form onSubmit={submit} className="mx-auto max-w-[920px] pb-12">
        <h1 className="mb-8 text-lg font-semibold">Editar case</h1>
        <label className="mb-8 block text-sm font-semibold">
          Título
          <Textarea
            value={title}
            disabled={busy}
            maxLength={500}
            rows={2}
            required
            onChange={(event) => setTitle(event.target.value)}
            className="mt-3 min-h-24 rounded-none p-4 font-display text-3xl"
          />
        </label>
        <label className="mb-8 block text-sm font-semibold">
          Resumo <span className="font-normal text-muted-foreground">(opcional)</span>
          <Textarea
            value={summary}
            disabled={busy}
            maxLength={5000}
            rows={4}
            onChange={(event) => setSummary(event.target.value)}
            className="mt-3 rounded-none p-4"
          />
        </label>
        <div className="mb-8 grid gap-6 md:grid-cols-3">
          <label className="text-sm font-semibold md:col-span-2">
            Organização principal
            <select
              value={primaryOrganizationId}
              disabled={busy}
              onChange={(event) => setPrimaryOrganizationId(event.target.value)}
              className="mt-2 min-h-11 w-full border border-rule bg-background px-3 font-normal"
            >
              <option value="">Selecionar depois</option>
              {saved.organizationOptions.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
            <span className="mt-2 block text-xs font-normal text-muted-foreground">
              Esta escolha descreve a operação; não altera a relação comercial da organização com a
              MM Editorial.
            </span>
          </label>
          <label className="text-sm font-semibold">
            Ano <span className="font-normal text-muted-foreground">(opcional)</span>
            <input
              value={year}
              disabled={busy}
              inputMode="numeric"
              maxLength={4}
              onChange={(event) => setYear(event.target.value.replace(/\D/g, ""))}
              className="mt-2 min-h-11 w-full border border-rule px-3 font-normal"
            />
          </label>
        </div>
        <label className="mb-8 block text-sm font-semibold">
          Endereço público
          <input
            value={slug}
            disabled={busy || saved.slugLocked}
            maxLength={120}
            onChange={(event) =>
              setSlug(event.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""))
            }
            className="mt-2 min-h-11 w-full border border-rule px-3 font-normal"
          />
          <span className="mt-2 block text-xs font-normal text-muted-foreground">
            {saved.slugLocked
              ? "O endereço foi reservado na primeira publicação."
              : `/cases/${slug}`}
          </span>
        </label>
        <CoverEditor
          cover={cover}
          review={mediaReview.find((item) => item.target === "case.cover")}
          servingOrigin={saved.servingOrigin ?? ""}
          disabled={busy}
          target="case.cover"
          onChange={(nextCover, seed) => {
            setCover(nextCover);
            setMediaReview((current) =>
              reconcileMediaReview(document, nextCover, current, seed, "case.cover"),
            );
          }}
        />
        <BodyEditor
          key={`${saved.id}:${saved.version}:${bodyInitial.blocks.length}`}
          initial={bodyInitial}
          disabled={busy}
          servingOrigin={saved.servingOrigin ?? ""}
          review={mediaReview}
          onChange={(nextDocument, seed) => {
            setDocument(nextDocument);
            setMediaReview((current) =>
              reconcileMediaReview(nextDocument, cover, current, seed, "case.cover"),
            );
          }}
        />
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
              {eventIds.map((id, index) => {
                const item = saved.eventOptions.find((option) => option.id === id);
                return (
                  <li
                    key={id}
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
                          : "Indisponível ou removido — verifique antes de publicar este case."}
                      </p>
                    </div>
                    <AdminButton
                      type="button"
                      variant="ghost"
                      disabled={busy}
                      onClick={() => {
                        if (busy) return;
                        setEventIds((current) => current.filter((current_id) => current_id !== id));
                      }}
                    >
                      Remover
                    </AdminButton>
                  </li>
                );
              })}
            </ol>
          ) : (
            <p className="mt-5 text-sm text-muted-foreground">Nenhum evento relacionado.</p>
          )}
        </section>
      </form>
      <details className="mx-auto mb-10 max-w-[920px] border-y border-rule py-4">
        <summary className="cursor-pointer text-sm font-semibold">Histórico de publicação</summary>
        {saved.history.length ? (
          <ol className="mt-4 space-y-3 text-sm">
            {saved.history.map((item, index) => (
              <li key={index} className="flex flex-wrap gap-3">
                <strong>
                  {item.action === "published"
                    ? "Publicado"
                    : item.action === "updated"
                      ? "Publicação atualizada"
                      : item.action === "republished"
                        ? "Republicado"
                        : "Retirado do ar"}
                </strong>
                {item.version ? <span>Versão {item.version}</span> : null}
                <time dateTime={item.at}>{dateLabel(item.at)}</time>
                {item.current ? <span>No ar</span> : null}
              </li>
            ))}
          </ol>
        ) : (
          <p className="mt-4 text-sm text-muted-foreground">Este case ainda não foi publicado.</p>
        )}
      </details>
      <AlertDialog open={!!action} onOpenChange={(open) => !open && !busy && setAction(null)}>
        <AlertDialogContent className="rounded-none">
          <AlertDialogHeader>
            <AlertDialogTitle>
              {action === "withdraw"
                ? "Retirar case do ar?"
                : publishWithoutOrganization
                  ? "Publicar sem organização relacionada?"
                  : `${publicationLabel}?`}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {action === "withdraw"
                ? "O case deixará o site, mas o rascunho, versões e endereço serão preservados."
                : publishWithoutOrganization
                  ? "Este case não possui uma organização principal vinculada. Ele será publicado normalmente, mas ficará sem relação com uma organização no CMS. Você poderá vincular uma organização depois e publicar uma atualização."
                  : "A versão salva e suas relações congeladas ficarão públicas."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="flex justify-end gap-3">
            <AdminButton disabled={busy} onClick={() => setAction(null)}>
              Cancelar
            </AdminButton>
            <AdminButton primary disabled={busy} onClick={() => void lifecycle()}>
              {publishWithoutOrganization ? "Publicar mesmo assim" : "Confirmar"}
            </AdminButton>
          </div>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog
        open={blocker.status === "blocked"}
        onOpenChange={(open) => !open && blocker.reset?.()}
      >
        <AlertDialogContent className="rounded-none">
          <AlertDialogHeader>
            <AlertDialogTitle>Há alterações não salvas</AlertDialogTitle>
            <AlertDialogDescription>
              Salve antes de sair ou descarte conscientemente as alterações locais.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="flex flex-wrap justify-end gap-3">
            <AdminButton onClick={() => blocker.reset?.()}>Continuar editando</AdminButton>
            <AdminButton onClick={() => blocker.proceed?.()}>Sair sem salvar</AdminButton>
            <AdminButton
              primary
              onClick={async () => {
                if (await save()) blocker.proceed?.();
              }}
            >
              Salvar e sair
            </AdminButton>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
