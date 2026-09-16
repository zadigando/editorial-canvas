import { useRef, useState } from "react";
import {
  getAdminCasePermanentDeleteDependencies,
  getAdminEventPermanentDeleteDependencies,
  getAdminOrganizationPermanentDeleteDependencies,
  permanentDeleteAdminArticle,
  permanentDeleteAdminCase,
  permanentDeleteAdminEvent,
  permanentDeleteAdminOrganization,
} from "../../admin/trash-functions";
import {
  permanentDeleteBlockerMessages,
  permanentDeleteFailureDisposition,
  permanentDeleteFailureMessage,
  type PermanentDeleteDependencies,
  type TrashedItem,
} from "../../admin/trash-ui";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogHeader,
  AlertDialogTitle,
} from "../ui/alert-dialog";
import { AdminButton } from "./common";

type Props = {
  item: TrashedItem;
  label: string;
  disabled: boolean;
  onMutationStart: (key: string) => boolean;
  onMutationEnd: () => void;
  onChanged: () => void | Promise<void>;
  onReconcile: () => void | Promise<void>;
  onFeedback: (message: string) => void;
};

async function dependencyPreview(item: TrashedItem): Promise<PermanentDeleteDependencies> {
  if (item.entityType === "article")
    return { entityType: "article", publicationHead: false, deletable: true };
  if (item.entityType === "case") {
    const result = await getAdminCasePermanentDeleteDependencies({ data: { id: item.id } });
    if (!result.ok) throw new Error(result.error.message);
    return { entityType: "case", ...result.data };
  }
  if (item.entityType === "event") {
    const result = await getAdminEventPermanentDeleteDependencies({ data: { id: item.id } });
    if (!result.ok) throw new Error(result.error.message);
    return { entityType: "event", ...result.data };
  }
  const result = await getAdminOrganizationPermanentDeleteDependencies({ data: { id: item.id } });
  if (!result.ok) throw new Error(result.error.message);
  return { entityType: "organization", ...result.data };
}

async function permanentlyDelete(item: TrashedItem) {
  const data = { id: item.id, expectedVersion: item.version };
  if (item.entityType === "article") return permanentDeleteAdminArticle({ data });
  if (item.entityType === "case") return permanentDeleteAdminCase({ data });
  if (item.entityType === "event") return permanentDeleteAdminEvent({ data });
  return permanentDeleteAdminOrganization({ data });
}

export function PermanentDeleteAction({
  item,
  label,
  disabled,
  onMutationStart,
  onMutationEnd,
  onChanged,
  onReconcile,
  onFeedback,
}: Props) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [dependencies, setDependencies] = useState<PermanentDeleteDependencies | null>(null);
  const [error, setError] = useState("");
  const [errorPhase, setErrorPhase] = useState<"preview" | "mutation" | null>(null);
  const [authoritativeBlock, setAuthoritativeBlock] = useState(false);
  const generation = useRef(0);
  const inFlight = useRef(false);
  const key = `${item.entityType}:${item.id}`;

  async function prepare(request = ++generation.current) {
    if (busy || item.entityType === "article") return;
    setLoading(true);
    setDependencies(null);
    setError("");
    setErrorPhase(null);
    setAuthoritativeBlock(false);
    try {
      const preview = await dependencyPreview(item);
      if (request !== generation.current) return;
      setDependencies(preview);
    } catch (cause) {
      if (request !== generation.current) return;
      setError(
        cause instanceof Error
          ? cause.message
          : "Não foi possível verificar as dependências. Tente novamente.",
      );
      setErrorPhase("preview");
    } finally {
      if (request === generation.current) setLoading(false);
    }
  }

  function requestDelete() {
    if (disabled || busy) return;
    const request = ++generation.current;
    setError("");
    setErrorPhase(null);
    setAuthoritativeBlock(false);
    setDependencies(
      item.entityType === "article"
        ? { entityType: "article", publicationHead: false, deletable: true }
        : null,
    );
    setOpen(true);
    if (item.entityType !== "article") void prepare(request);
  }

  function closeDialog() {
    if (busy) return;
    generation.current++;
    setOpen(false);
    setLoading(false);
  }

  async function refreshTrash(refresh: () => void | Promise<void>) {
    try {
      await refresh();
    } catch {
      onFeedback("A lixeira não pôde ser atualizada automaticamente. Atualize a página.");
    }
  }

  async function confirm() {
    if (inFlight.current || busy || disabled || loading || !dependencies?.deletable || error)
      return;
    if (!onMutationStart(key)) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    setErrorPhase(null);
    try {
      const result = await permanentlyDelete(item);
      if (!result.ok) {
        setError(result.error.message);
        setErrorPhase("mutation");
        return;
      }
      if (result.data.ok) {
        generation.current++;
        setOpen(false);
        await refreshTrash(onChanged);
        return;
      }

      const { reason } = result.data;
      if (reason === "blocked") {
        const blockers = result.data.blockers;
        if (item.entityType === "article")
          setDependencies({
            entityType: "article",
            publicationHead: blockers.publicationHead,
            deletable: false,
          });
        else if (
          item.entityType === "case" &&
          "homeCurationPosition" in blockers &&
          "relatedArticleDraftCount" in blockers &&
          (blockers.homeCurationPosition === null ||
            typeof blockers.homeCurationPosition === "number") &&
          typeof blockers.relatedArticleDraftCount === "number"
        )
          setDependencies({
            entityType: "case",
            publicationHead: blockers.publicationHead,
            homeCurationPosition: blockers.homeCurationPosition,
            relatedArticleDraftCount: blockers.relatedArticleDraftCount,
            deletable: false,
          });
        else if (
          item.entityType === "organization" &&
          "referencedByCaseCount" in blockers &&
          "referencedByArticleCount" in blockers &&
          "referencedByEventCount" in blockers &&
          typeof blockers.referencedByCaseCount === "number" &&
          typeof blockers.referencedByArticleCount === "number" &&
          typeof blockers.referencedByEventCount === "number"
        )
          setDependencies({
            entityType: "organization",
            publicationHead: blockers.publicationHead,
            referencedByCaseCount: blockers.referencedByCaseCount,
            referencedByArticleCount: blockers.referencedByArticleCount,
            referencedByEventCount: blockers.referencedByEventCount,
            deletable: false,
          });
        else if (
          item.entityType === "event" &&
          "relatedCaseDraftCount" in blockers &&
          "relatedArticleDraftCount" in blockers &&
          typeof blockers.relatedCaseDraftCount === "number" &&
          typeof blockers.relatedArticleDraftCount === "number"
        )
          setDependencies({
            entityType: "event",
            publicationHead: blockers.publicationHead,
            relatedCaseDraftCount: blockers.relatedCaseDraftCount,
            relatedArticleDraftCount: blockers.relatedArticleDraftCount,
            deletable: false,
          });
        else {
          setDependencies(null);
          setError("Não foi possível validar os bloqueios atuais. Verifique novamente.");
          setErrorPhase("preview");
          return;
        }
        setAuthoritativeBlock(true);
        return;
      }

      const disposition = permanentDeleteFailureDisposition(reason);
      onFeedback(permanentDeleteFailureMessage(reason));
      if (disposition === "removed" || disposition === "reconcile") {
        generation.current++;
        setOpen(false);
        await refreshTrash(onReconcile);
      }
    } catch {
      setError("Não foi possível excluir permanentemente este item. Tente novamente.");
      setErrorPhase("mutation");
    } finally {
      inFlight.current = false;
      setBusy(false);
      onMutationEnd();
    }
  }

  const blockerMessages = dependencies ? permanentDeleteBlockerMessages(dependencies) : [];
  const confirmationDisabled = disabled || busy || loading || !dependencies?.deletable || !!error;

  return (
    <>
      <AdminButton
        disabled={disabled || busy}
        aria-label={`Excluir permanentemente ${label}`}
        className="border-destructive text-destructive hover:bg-destructive hover:text-destructive-foreground"
        onClick={requestDelete}
      >
        Excluir permanentemente…
      </AdminButton>

      <AlertDialog open={open} onOpenChange={(next) => !next && closeDialog()}>
        <AlertDialogContent className="max-w-[min(600px,calc(100vw-32px))] rounded-none shadow-none sm:rounded-none">
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir permanentemente?</AlertDialogTitle>
            <AlertDialogDescription>
              “{label}” será removido permanentemente e não poderá ser restaurado. Esta ação é
              irreversível. O registro da exclusão será preservado para auditoria. Mídias
              armazenadas não são excluídas automaticamente.
            </AlertDialogDescription>
          </AlertDialogHeader>

          {loading ? (
            <p role="status" aria-live="polite" className="text-sm text-muted-foreground">
              Verificando dependências…
            </p>
          ) : null}

          {blockerMessages.length ? (
            <div
              role={authoritativeBlock ? "alert" : undefined}
              className="border-y border-rule py-4"
            >
              {authoritativeBlock ? (
                <p className="mb-3 text-sm font-semibold text-destructive">
                  O estado mudou desde a última verificação. A exclusão não foi realizada.
                </p>
              ) : null}
              <ul className="space-y-2 text-sm">
                {blockerMessages.map((message) => (
                  <li key={message}>{message}</li>
                ))}
              </ul>
              {authoritativeBlock && item.entityType !== "article" ? (
                <AdminButton className="mt-4" disabled={busy} onClick={() => void prepare()}>
                  Verificar novamente
                </AdminButton>
              ) : null}
            </div>
          ) : null}

          {error ? (
            <div
              role="alert"
              className="border-l-2 border-destructive pl-4 text-sm text-destructive"
            >
              <p>{error}</p>
              <AdminButton
                className="mt-3"
                disabled={loading || busy}
                onClick={() => {
                  if (errorPhase === "preview") void prepare();
                  else {
                    setError("");
                    setErrorPhase(null);
                  }
                }}
              >
                Tentar novamente
              </AdminButton>
            </div>
          ) : null}

          <div className="flex flex-wrap justify-end gap-3">
            <AdminButton disabled={busy} onClick={closeDialog}>
              Cancelar
            </AdminButton>
            <AdminButton
              disabled={confirmationDisabled}
              className="border-destructive bg-destructive text-destructive-foreground hover:bg-destructive/90 hover:text-destructive-foreground"
              onClick={() => void confirm()}
            >
              {busy ? "Excluindo…" : "Excluir permanentemente"}
            </AdminButton>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
