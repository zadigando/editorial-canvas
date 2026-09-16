import { useRef, useState } from "react";
import { Link, useNavigate, useRouter } from "@tanstack/react-router";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "../ui/dialog";
import { AdminButton, Situation } from "./common";
import { OccurrenceEditor } from "./OccurrenceEditor";
import { createAdminEvent } from "../../admin/event-functions";
import type { EventListPage } from "../../admin/event-contracts";
import { dateLabel } from "../../admin/format";
import { blankOccurrence } from "../../admin/event-format";
import { defaultFilters } from "../../admin/contracts";
import { TrashAction } from "./TrashAction";

export function EventList({ data }: { data: EventListPage }) {
  const navigate = useNavigate();
  const router = useRouter();
  const [creating, setCreating] = useState(false);
  const [title, setTitle] = useState("");
  const [occurrence, setOccurrence] = useState(blankOccurrence());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const createInFlight = useRef(false);
  const canCreate = title.trim() && occurrence.start.trim();
  async function create() {
    if (!canCreate || busy || createInFlight.current) return;
    createInFlight.current = true;
    setBusy(true);
    setError("");
    try {
      const result = await createAdminEvent({ data: { title, occurrence } });
      if (!result.ok) return setError(result.error.message);
      await navigate({
        to: "/admin/eventos/$contentId",
        params: { contentId: result.data.id },
        search: defaultFilters,
      });
    } catch {
      setError("Não foi possível criar o evento.");
    } finally {
      createInFlight.current = false;
      setBusy(false);
    }
  }
  return (
    <>
      <header className="mb-8 flex flex-wrap items-end justify-between gap-5 border-b border-rule pb-6">
        <div>
          <p className="chapter-marker text-brand-accent">Agenda</p>
          <h1 className="mt-2 font-display text-4xl">Eventos</h1>
        </div>
        <AdminButton
          primary
          onClick={() => {
            setTitle("");
            setOccurrence(blankOccurrence());
            setError("");
            setCreating(true);
          }}
        >
          Novo evento
        </AdminButton>
      </header>
      {data.items.length ? (
        <div className="border-t border-foreground">
          {data.items.map((item) => (
            <article
              key={item.id}
              className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 border-b border-rule py-5 lg:grid-cols-[minmax(0,1fr)_190px_170px_48px]"
            >
              <div className="min-w-0">
                <Link
                  to="/admin/eventos/$contentId"
                  params={{ contentId: item.id }}
                  search={defaultFilters}
                  className="break-words text-lg font-semibold hover:text-brand-accent"
                >
                  {item.title}
                </Link>
                {item.summary ? (
                  <p className="mt-2 line-clamp-2 text-sm text-muted-foreground">{item.summary}</p>
                ) : null}
              </div>
              <span className="col-span-2 lg:col-span-1">
                <Situation value={item.situation} />
              </span>
              <time
                dateTime={item.lastActivity}
                className="col-span-2 text-sm text-muted-foreground lg:col-span-1"
              >
                {dateLabel(item.lastActivity)}
              </time>
              <div className="row-start-1 justify-self-end lg:col-start-4">
                <TrashAction
                  entityType="event"
                  id={item.id}
                  label={item.title}
                  situation={item.situation}
                  onChanged={() => router.invalidate()}
                  onReconcile={() => router.invalidate()}
                />
              </div>
            </article>
          ))}
        </div>
      ) : (
        <section className="border-y border-rule py-14 text-center">
          <p className="mb-5">O primeiro evento começa por uma data real e um título provisório.</p>
          <AdminButton
            primary
            onClick={() => {
              setTitle("");
              setOccurrence(blankOccurrence());
              setError("");
              setCreating(true);
            }}
          >
            Novo evento
          </AdminButton>
        </section>
      )}
      {data.total > data.limit ? (
        <p className="mt-5 text-sm text-muted-foreground">
          Mostrando os {data.limit} eventos com atividade mais recente, de {data.total}.
        </p>
      ) : null}
      <Dialog open={creating} onOpenChange={(open) => !busy && setCreating(open)}>
        <DialogContent className="rounded-none sm:rounded-none">
          <DialogHeader>
            <DialogTitle>Novo evento</DialogTitle>
            <DialogDescription>
              O título pode ser provisório. Informe a data real conhecida — nunca a data de hoje por
              padrão. Local, organizações, capa e narrativa entram no editor.
            </DialogDescription>
          </DialogHeader>
          <label className="text-sm">
            Título
            <input
              autoFocus
              value={title}
              maxLength={500}
              disabled={busy}
              onChange={(event) => setTitle(event.target.value)}
              className="mt-2 min-h-11 w-full border border-rule px-3"
            />
          </label>
          <OccurrenceEditor value={occurrence} onChange={setOccurrence} disabled={busy} />
          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}
          <div className="flex justify-end gap-3">
            <AdminButton disabled={busy} onClick={() => setCreating(false)}>
              Cancelar
            </AdminButton>
            <AdminButton primary disabled={busy || !canCreate} onClick={() => void create()}>
              {busy ? "Criando…" : "Criar evento"}
            </AdminButton>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
