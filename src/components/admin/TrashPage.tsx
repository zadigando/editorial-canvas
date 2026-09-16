import { useRef, useState } from "react";
import { useRouter } from "@tanstack/react-router";
import {
  restoreAdminArticle,
  restoreAdminCase,
  restoreAdminEvent,
  restoreAdminOrganization,
} from "../../admin/trash-functions";
import { restoreFailureMessage, type AdminTrashData, type TrashedItem } from "../../admin/trash-ui";
import { kindLabels } from "../../admin/contracts";
import { dateLabel } from "../../admin/format";
import { AdminButton, Situation } from "./common";
import { PermanentDeleteAction } from "./PermanentDeleteAction";

async function restore(item: TrashedItem) {
  const data = { id: item.id, expectedVersion: item.version };
  if (item.entityType === "article") return restoreAdminArticle({ data });
  if (item.entityType === "case") return restoreAdminCase({ data });
  if (item.entityType === "event") return restoreAdminEvent({ data });
  return restoreAdminOrganization({ data });
}

export function TrashPage({ data }: { data: AdminTrashData }) {
  const router = useRouter();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<"restore" | "permanent-delete" | null>(null);
  const [error, setError] = useState("");
  const inFlight = useRef(false);
  const total =
    data.articles.total + data.cases.total + data.organizations.total + data.events.total;

  async function restoreItem(item: TrashedItem) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusyId(`${item.entityType}:${item.id}`);
    setBusyAction("restore");
    setError("");
    try {
      const result = await restore(item);
      if (!result.ok) {
        setError(result.error.message);
        return;
      }
      if (!result.data.ok) setError(restoreFailureMessage(result.data.reason));
      await router.invalidate();
    } catch {
      setError("Não foi possível restaurar o item. Tente novamente.");
    } finally {
      inFlight.current = false;
      setBusyId(null);
      setBusyAction(null);
    }
  }

  function beginPermanentDelete(key: string) {
    if (inFlight.current) return false;
    inFlight.current = true;
    setBusyId(key);
    setBusyAction("permanent-delete");
    setError("");
    return true;
  }

  function endPermanentDelete() {
    inFlight.current = false;
    setBusyId(null);
    setBusyAction(null);
  }

  return (
    <>
      <header className="mb-8 border-b border-rule pb-6">
        <p className="chapter-marker text-brand-accent">Arquivo recuperável</p>
        <h1 className="mt-2 font-display text-4xl">Lixeira</h1>
        <p className="mt-4 max-w-2xl text-sm leading-relaxed text-muted-foreground">
          Itens removidos das listas editoriais aparecem aqui e podem ser restaurados. Restaurar não
          republica o conteúdo nem altera as relações preservadas.
        </p>
      </header>

      {error ? (
        <p
          role="alert"
          className="mb-6 border-l-2 border-destructive pl-4 text-sm text-destructive"
        >
          {error}
        </p>
      ) : null}

      {total === 0 ? (
        <section className="border-y border-rule py-14 text-center">
          <h2 className="font-display text-2xl">A lixeira está vazia.</h2>
          <p className="mx-auto mt-3 max-w-lg text-sm text-muted-foreground">
            Itens removidos das listas editoriais aparecerão aqui e poderão ser restaurados.
          </p>
        </section>
      ) : (
        <div className="space-y-10">
          <TrashGroup
            title="Conteúdos"
            items={data.articles.items}
            total={data.articles.total}
            limit={data.articles.limit}
            busyId={busyId}
            busyAction={busyAction}
            onRestore={restoreItem}
            onPermanentDeleteStart={beginPermanentDelete}
            onPermanentDeleteEnd={endPermanentDelete}
            onChanged={() => router.invalidate()}
            onFeedback={setError}
          />
          <TrashGroup
            title="Cases"
            items={data.cases.items}
            total={data.cases.total}
            limit={data.cases.limit}
            busyId={busyId}
            busyAction={busyAction}
            onRestore={restoreItem}
            onPermanentDeleteStart={beginPermanentDelete}
            onPermanentDeleteEnd={endPermanentDelete}
            onChanged={() => router.invalidate()}
            onFeedback={setError}
          />
          <TrashGroup
            title="Clientes"
            items={data.organizations.items}
            total={data.organizations.total}
            limit={data.organizations.limit}
            busyId={busyId}
            busyAction={busyAction}
            onRestore={restoreItem}
            onPermanentDeleteStart={beginPermanentDelete}
            onPermanentDeleteEnd={endPermanentDelete}
            onChanged={() => router.invalidate()}
            onFeedback={setError}
          />
          <TrashGroup
            title="Eventos"
            items={data.events.items}
            total={data.events.total}
            limit={data.events.limit}
            busyId={busyId}
            busyAction={busyAction}
            onRestore={restoreItem}
            onPermanentDeleteStart={beginPermanentDelete}
            onPermanentDeleteEnd={endPermanentDelete}
            onChanged={() => router.invalidate()}
            onFeedback={setError}
          />
        </div>
      )}
    </>
  );
}

function TrashGroup({
  title,
  items,
  total,
  limit,
  busyId,
  busyAction,
  onRestore,
  onPermanentDeleteStart,
  onPermanentDeleteEnd,
  onChanged,
  onFeedback,
}: {
  title: string;
  items: TrashedItem[];
  total: number;
  limit: number;
  busyId: string | null;
  busyAction: "restore" | "permanent-delete" | null;
  onRestore: (item: TrashedItem) => Promise<void>;
  onPermanentDeleteStart: (key: string) => boolean;
  onPermanentDeleteEnd: () => void;
  onChanged: () => void | Promise<void>;
  onFeedback: (message: string) => void;
}) {
  if (!items.length) return null;
  return (
    <section aria-labelledby={`trash-${title}`}>
      <h2 id={`trash-${title}`} className="mb-3 font-display text-2xl">
        {title}
      </h2>
      <div className="border-t border-foreground">
        {items.map((item) => {
          const label = item.entityType === "organization" ? item.name : item.title;
          const key = `${item.entityType}:${item.id}`;
          return (
            <article
              key={key}
              className="grid gap-3 border-b border-rule py-5 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start"
            >
              <div className="min-w-0">
                <h3 className="break-words text-lg font-semibold">{label}</h3>
                <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2">
                  {item.entityType === "article" ? (
                    <span className="text-sm">{kindLabels[item.kind]}</span>
                  ) : null}
                  <Situation value={item.situation} />
                  <time dateTime={item.trashedAt} className="text-sm text-muted-foreground">
                    Movido em {dateLabel(item.trashedAt, true)}
                  </time>
                </div>
                <p className="mt-2 break-all text-xs text-muted-foreground">
                  Movido por {item.trashedBy}
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-start gap-2 sm:max-w-md sm:justify-end">
                <AdminButton
                  disabled={busyId !== null}
                  aria-label={`Restaurar ${label}`}
                  onClick={() => void onRestore(item)}
                >
                  {busyId === key && busyAction === "restore" ? "Restaurando…" : "Restaurar"}
                </AdminButton>
                <PermanentDeleteAction
                  item={item}
                  label={label}
                  disabled={busyId !== null}
                  onMutationStart={onPermanentDeleteStart}
                  onMutationEnd={onPermanentDeleteEnd}
                  onChanged={onChanged}
                  onReconcile={onChanged}
                  onFeedback={onFeedback}
                />
              </div>
            </article>
          );
        })}
      </div>
      {total > items.length ? (
        <p className="mt-3 text-sm text-muted-foreground">
          Mostrando {Math.min(items.length, limit)} itens mais recentes, de {total}.
        </p>
      ) : null}
    </section>
  );
}
