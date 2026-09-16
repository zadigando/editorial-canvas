import { useRef, useState } from "react";
import { Ellipsis } from "lucide-react";
import {
  getAdminCaseTrashDependencies,
  getAdminOrganizationTrashDependencies,
  trashAdminArticle,
  trashAdminCase,
  trashAdminEvent,
  trashAdminOrganization,
} from "../../admin/trash-functions";
import { openAdminDraft } from "../../admin/functions";
import { openAdminCase } from "../../admin/case-functions";
import { openAdminOrganization } from "../../admin/organization-functions";
import { openAdminEvent } from "../../admin/event-functions";
import type { EditorialSituation } from "../../admin/contracts";
import {
  caseDependencyMessages,
  isLiveSituation,
  organizationDependencyMessages,
  trashFailureDisposition,
  trashFailureMessage,
  withdrawFirstMessage,
  type TrashDependencies,
  type TrashEntityType,
} from "../../admin/trash-ui";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogHeader,
  AlertDialogTitle,
} from "../ui/alert-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu";
import { AdminButton } from "./common";

type Props = {
  entityType: TrashEntityType;
  id: string;
  label: string;
  situation: EditorialSituation;
  version?: number;
  placement?: "row" | "editor";
  disabled?: boolean;
  disabledMessage?: string | undefined;
  onChanged: () => void | Promise<void>;
  onReconcile?: (() => void | Promise<void>) | undefined;
};

async function currentVersion(entityType: TrashEntityType, id: string) {
  const result =
    entityType === "article"
      ? await openAdminDraft({ data: { id } })
      : entityType === "case"
        ? await openAdminCase({ data: { id } })
        : entityType === "event"
          ? await openAdminEvent({ data: { id } })
          : await openAdminOrganization({ data: { id } });
  if (!result.ok) throw new Error(result.error.message);
  return result.data.version;
}

async function dependencies(entityType: TrashEntityType, id: string): Promise<TrashDependencies> {
  if (entityType === "article") return { entityType };
  if (entityType === "event") return { entityType };
  if (entityType === "case") {
    const result = await getAdminCaseTrashDependencies({ data: { id } });
    if (!result.ok) throw new Error(result.error.message);
    return { entityType, ...result.data };
  }
  const result = await getAdminOrganizationTrashDependencies({ data: { id } });
  if (!result.ok) throw new Error(result.error.message);
  return { entityType, ...result.data };
}

async function moveToTrash(entityType: TrashEntityType, id: string, expectedVersion: number) {
  if (entityType === "article") return trashAdminArticle({ data: { id, expectedVersion } });
  if (entityType === "case") return trashAdminCase({ data: { id, expectedVersion } });
  if (entityType === "event") return trashAdminEvent({ data: { id, expectedVersion } });
  return trashAdminOrganization({ data: { id, expectedVersion } });
}

export function TrashAction({
  entityType,
  id,
  label,
  situation,
  version,
  placement = "row",
  disabled = false,
  disabledMessage,
  onChanged,
  onReconcile,
}: Props) {
  const [open, setOpen] = useState(false);
  const [publicationInfoOpen, setPublicationInfoOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [preparedVersion, setPreparedVersion] = useState<number | null>(null);
  const [impact, setImpact] = useState<TrashDependencies | null>(null);
  const [error, setError] = useState("");
  const inFlight = useRef(false);
  const publicationBlocked = isLiveSituation(situation);

  async function prepare() {
    if (loading || busy) return;
    setLoading(true);
    setError("");
    setPreparedVersion(null);
    setImpact(null);
    try {
      const [resolvedVersion, resolvedImpact] = await Promise.all([
        version === undefined ? currentVersion(entityType, id) : Promise.resolve(version),
        dependencies(entityType, id),
      ]);
      setPreparedVersion(resolvedVersion);
      setImpact(resolvedImpact);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível verificar o impacto.");
    } finally {
      setLoading(false);
    }
  }

  function requestTrash() {
    if (disabled || busy) return;
    if (placement === "editor" && publicationBlocked) {
      setPublicationInfoOpen(true);
      return;
    }
    if (publicationBlocked) return;
    setOpen(true);
    void prepare();
  }

  async function confirm() {
    if (inFlight.current || busy || preparedVersion === null || !impact) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      const result = await moveToTrash(entityType, id, preparedVersion);
      if (!result.ok) {
        setError(result.error.message);
        return;
      }
      if (!result.data.ok) {
        setError(trashFailureMessage(result.data.reason));
        const disposition = trashFailureDisposition(result.data.reason);
        if (disposition === "removed") {
          setOpen(false);
          await onChanged();
        } else if (disposition === "reconcile") {
          await onReconcile?.();
        }
        return;
      }
      setOpen(false);
      await onChanged();
    } catch {
      setError("Não foi possível mover este item para a lixeira. Tente novamente.");
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  const messages =
    impact?.entityType === "case"
      ? caseDependencyMessages(impact)
      : impact?.entityType === "organization"
        ? organizationDependencyMessages(impact)
        : [];
  const controlDisabled = disabled || busy || (placement === "row" && publicationBlocked);
  const rowGuidance = publicationBlocked ? withdrawFirstMessage : disabledMessage;
  const editorGuidance = disabledMessage;

  return (
    <>
      {placement === "row" ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <AdminButton aria-label={`Ações para ${label}`} className="size-10 shrink-0 px-0">
              <Ellipsis aria-hidden />
            </AdminButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="max-w-64 rounded-none">
            <DropdownMenuItem
              disabled={controlDisabled}
              className="text-destructive focus:text-destructive"
              onSelect={requestTrash}
            >
              Excluir…
            </DropdownMenuItem>
            {rowGuidance ? (
              <DropdownMenuLabel className="max-w-60 whitespace-normal text-xs font-normal text-muted-foreground">
                {rowGuidance}
              </DropdownMenuLabel>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : (
        <div className="flex max-w-56 flex-col items-start gap-1">
          <AdminButton
            disabled={controlDisabled}
            aria-describedby={editorGuidance ? `trash-guidance-${id}` : undefined}
            onClick={requestTrash}
          >
            Excluir…
          </AdminButton>
          {editorGuidance ? (
            <span
              id={`trash-guidance-${id}`}
              className="text-xs leading-snug text-muted-foreground"
            >
              {editorGuidance}
            </span>
          ) : null}
        </div>
      )}

      <AlertDialog open={publicationInfoOpen} onOpenChange={setPublicationInfoOpen}>
        <AlertDialogContent className="max-w-[min(560px,calc(100vw-32px))] rounded-none sm:rounded-none">
          <AlertDialogHeader>
            <AlertDialogTitle>Este conteúdo está publicado</AlertDialogTitle>
            <AlertDialogDescription>
              Para enviá-lo à Lixeira, retire-o da publicação primeiro.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="flex justify-end">
            <AdminButton onClick={() => setPublicationInfoOpen(false)}>Entendi</AdminButton>
          </div>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={open} onOpenChange={(next) => !busy && setOpen(next)}>
        <AlertDialogContent className="max-w-[min(560px,calc(100vw-32px))] rounded-none sm:rounded-none">
          <AlertDialogHeader>
            <AlertDialogTitle>Mover para a lixeira?</AlertDialogTitle>
            <AlertDialogDescription>
              “{label}” sairá das listas editoriais normais e poderá ser restaurado depois. As
              relações existentes serão preservadas. Restaurar não republica o conteúdo.
            </AlertDialogDescription>
          </AlertDialogHeader>

          {loading ? (
            <p role="status" className="text-sm text-muted-foreground">
              Verificando impacto…
            </p>
          ) : null}
          {messages.length ? (
            <ul className="space-y-2 border-y border-rule py-4 text-sm">
              {messages.map((message) => (
                <li key={message}>{message}</li>
              ))}
            </ul>
          ) : null}
          {error ? (
            <div
              role="alert"
              className="border-l-2 border-destructive pl-4 text-sm text-destructive"
            >
              <p>{error}</p>
              {preparedVersion === null || impact === null ? (
                <AdminButton
                  className="mt-3"
                  disabled={loading || busy}
                  onClick={() => void prepare()}
                >
                  Tentar novamente
                </AdminButton>
              ) : null}
            </div>
          ) : null}

          <div className="flex flex-wrap justify-end gap-3">
            <AdminButton disabled={busy} onClick={() => setOpen(false)}>
              Cancelar
            </AdminButton>
            <AdminButton
              disabled={busy || loading || preparedVersion === null || impact === null || !!error}
              className="border-destructive bg-destructive text-destructive-foreground hover:bg-destructive/90 hover:text-destructive-foreground"
              onClick={() => void confirm()}
            >
              {busy ? "Movendo…" : "Mover para a lixeira"}
            </AdminButton>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
