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
import { OccurrenceEditor } from "./OccurrenceEditor";
import type { EventDraftView } from "../../admin/event-contracts";
import {
  openAdminEvent,
  publishAdminEvent,
  saveAdminEvent,
  withdrawAdminEvent,
} from "../../admin/event-functions";
import { dateLabel } from "../../admin/format";
import { defaultFilters } from "../../admin/contracts";
import { TrashAction } from "./TrashAction";
import { reconcileMediaReview, type MediaReviewChoice } from "../../admin/media";
import type { OrganizationReference } from "../../content/domain/archive";

const roleLabels: Record<OrganizationReference["role"], string> = {
  "operation-client": "Cliente da operação",
  mentioned: "Mencionada",
  partner: "Parceira",
};

export function EventEditor({ initial }: { initial: EventDraftView }) {
  const navigate = useNavigate();
  const [saved, setSaved] = useState(initial);
  const [title, setTitle] = useState(initial.title);
  const [summary, setSummary] = useState(initial.summary);
  const [slug, setSlug] = useState(initial.slug);
  const [occurrence, setOccurrence] = useState(initial.occurrence);
  const [location, setLocation] = useState(initial.location ?? "");
  const [organizationRefs, setOrganizationRefs] = useState(initial.organizationRefs);
  const [orgToAdd, setOrgToAdd] = useState("");
  const [roleToAdd, setRoleToAdd] = useState<OrganizationReference["role"]>("mentioned");
  const [cover, setCover] = useState(initial.cover);
  const [document, setDocument] = useState(initial.document);
  const [bodyInitial, setBodyInitial] = useState(initial.document);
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
    occurrence,
    location,
    organizationRefs,
    cover,
    document,
    mediaReview,
  };
  const savedSnapshot = {
    title: saved.title,
    summary: saved.summary,
    slug: saved.slug,
    occurrence: saved.occurrence,
    location: saved.location ?? "",
    organizationRefs: saved.organizationRefs,
    cover: saved.cover,
    document: saved.document,
    mediaReview: saved.mediaReview,
  };
  const dirty = JSON.stringify(snapshot) !== JSON.stringify(savedSnapshot);
  const blocker = useBlocker({
    shouldBlockFn: () => dirty || busy,
    enableBeforeUnload: dirty || busy,
    withResolver: true,
  });

  function applyServer(next: EventDraftView) {
    setSaved(next);
    setTitle(next.title);
    setSummary(next.summary);
    setSlug(next.slug);
    setOccurrence(next.occurrence);
    setLocation(next.location ?? "");
    setOrganizationRefs(next.organizationRefs);
    setCover(next.cover);
    setDocument(next.document);
    setMediaReview(next.mediaReview);
    setBodyInitial(next.document);
    setConflict(false);
  }
  async function save() {
    if (inFlight.current || conflict) return null;
    if (!dirty) return saved;
    if (!title.trim()) {
      setError("Informe o título do evento.");
      return null;
    }
    if (!occurrence.start.trim()) {
      setError("Informe a data de início do evento.");
      return null;
    }
    inFlight.current = true;
    setBusy(true);
    setError("");
    setFeedback("");
    try {
      const result = await saveAdminEvent({
        data: {
          id: saved.id,
          expectedVersion: saved.version,
          title,
          summary,
          slug,
          occurrence,
          location,
          organizationRefs,
          cover,
          document,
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
    const href = `/admin/previa-evento/${encodeURIComponent(draft.id)}?version=${draft.version}`;
    if (tab) tab.location.replace(href);
    else window.open(href, "_blank", "noopener");
  }
  async function lifecycle() {
    if (!action || dirty || busy || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      const fn = action === "publish" ? publishAdminEvent : withdrawAdminEvent;
      const result = await fn({ data: { id: saved.id, expectedVersion: saved.version } });
      if (!result.ok) return setError(result.error.message);
      if (!result.data.ok) {
        if (result.data.reason === "conflict") setConflict(true);
        else setError(result.data.message);
        return;
      }
      const reopened = await openAdminEvent({ data: { id: saved.id } });
      if (!reopened.ok) return setError("A operação terminou. Recarregue para confirmar.");
      applyServer(reopened.data);
      setFeedback(
        action === "withdraw"
          ? "Evento retirado do ar; rascunho e histórico foram preservados."
          : result.data.changed
            ? "Evento publicado no site."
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
      const result = await openAdminEvent({ data: { id: saved.id } });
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
  const canAddOrganization =
    !!orgToAdd &&
    !organizationRefs.some((item) => item.organizationId === orgToAdd && item.role === roleToAdd);
  return (
    <>
      <div className="sticky top-0 z-20 mb-8 flex flex-wrap items-center justify-between gap-4 border-b border-rule bg-background py-4">
        <Link
          to="/admin/eventos"
          search={defaultFilters}
          className="text-sm hover:text-brand-accent"
        >
          ← Voltar para Eventos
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
            entityType="event"
            id={saved.id}
            label={saved.title}
            situation={saved.situation}
            version={saved.version}
            disabled={dirty || busy || conflict}
            disabledMessage={dirty ? "Salve as alterações antes de excluir." : undefined}
            onChanged={() =>
              navigate({ to: "/admin/eventos", search: defaultFilters, replace: true })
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
        <h1 className="mb-8 text-lg font-semibold">Editar evento</h1>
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
        <OccurrenceEditor value={occurrence} onChange={setOccurrence} disabled={busy} />
        <label className="mb-8 block text-sm font-semibold">
          Local <span className="font-normal text-muted-foreground">(opcional)</span>
          <input
            value={location}
            disabled={busy}
            maxLength={500}
            onChange={(event) => setLocation(event.target.value)}
            className="mt-2 min-h-11 w-full border border-rule px-3 font-normal"
          />
        </label>
        <section
          className="mb-8 border-y border-rule py-5"
          aria-labelledby="event-organizations-title"
        >
          <h2 id="event-organizations-title" className="text-sm font-semibold">
            Organizações relacionadas{" "}
            <span className="font-normal text-muted-foreground">(opcional)</span>
          </h2>
          <div className="mt-4 flex flex-col gap-3 sm:flex-row">
            <select
              aria-label="Selecionar organização"
              value={orgToAdd}
              disabled={busy}
              onChange={(event) => setOrgToAdd(event.target.value)}
              className="min-h-11 min-w-0 flex-1 border border-rule bg-background px-3 text-sm"
            >
              <option value="">Selecione uma organização</option>
              {saved.organizationOptions.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
            <select
              aria-label="Papel da organização"
              value={roleToAdd}
              disabled={busy}
              onChange={(event) =>
                setRoleToAdd(event.target.value as OrganizationReference["role"])
              }
              className="min-h-11 border border-rule bg-background px-3 text-sm"
            >
              {Object.entries(roleLabels).map(([role, label]) => (
                <option key={role} value={role}>
                  {label}
                </option>
              ))}
            </select>
            <AdminButton
              type="button"
              disabled={busy || !canAddOrganization}
              onClick={() => {
                if (!canAddOrganization) return;
                setOrganizationRefs((current) => [
                  ...current,
                  { organizationId: orgToAdd, role: roleToAdd },
                ]);
                setOrgToAdd("");
              }}
            >
              Adicionar organização
            </AdminButton>
          </div>
          {organizationRefs.length ? (
            <ol className="mt-5 space-y-3">
              {organizationRefs.map((reference, index) => {
                const option = saved.organizationOptions.find(
                  (item) => item.id === reference.organizationId,
                );
                return (
                  <li
                    key={`${reference.organizationId}:${reference.role}`}
                    className="flex items-start justify-between gap-4 border-t border-rule pt-3"
                  >
                    <p className="text-sm">
                      <span className="font-semibold">
                        {option?.name ?? "Organização indisponível"}
                      </span>
                      {" · "}
                      {roleLabels[reference.role]}
                    </p>
                    <AdminButton
                      type="button"
                      variant="ghost"
                      disabled={busy}
                      onClick={() => {
                        setOrganizationRefs((current) => current.filter((_, i) => i !== index));
                      }}
                    >
                      Remover
                    </AdminButton>
                  </li>
                );
              })}
            </ol>
          ) : (
            <p className="mt-5 text-sm text-muted-foreground">Nenhuma organização relacionada.</p>
          )}
        </section>
        <label className="mb-8 block text-sm font-semibold">
          Endereço canônico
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
              ? "Este caminho foi reservado na primeira publicação. Não existe ainda uma página pública para eventos — o caminho é apenas canônico/reservado."
              : `/eventos/${slug} — caminho canônico reservado; a página pública ainda não existe.`}
          </span>
        </label>
        <CoverEditor
          cover={cover}
          review={mediaReview.find((item) => item.target === "event.cover")}
          servingOrigin={saved.servingOrigin ?? ""}
          disabled={busy}
          target="event.cover"
          onChange={(nextCover, seed) => {
            setCover(nextCover);
            setMediaReview((current) =>
              reconcileMediaReview(document, nextCover, current, seed, "event.cover"),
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
              reconcileMediaReview(nextDocument, cover, current, seed, "event.cover"),
            );
          }}
        />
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
          <p className="mt-4 text-sm text-muted-foreground">Este evento ainda não foi publicado.</p>
        )}
      </details>
      <AlertDialog open={!!action} onOpenChange={(open) => !open && !busy && setAction(null)}>
        <AlertDialogContent className="rounded-none">
          <AlertDialogHeader>
            <AlertDialogTitle>
              {action === "withdraw" ? "Retirar evento do ar?" : `${publicationLabel}?`}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {action === "withdraw"
                ? "O evento deixará o site, mas o rascunho, versões e endereço serão preservados."
                : "A versão salva e suas relações congeladas ficarão públicas."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="flex justify-end gap-3">
            <AdminButton disabled={busy} onClick={() => setAction(null)}>
              Cancelar
            </AdminButton>
            <AdminButton primary disabled={busy} onClick={() => void lifecycle()}>
              Confirmar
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
