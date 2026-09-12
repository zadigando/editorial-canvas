import { useRef, useState } from "react";
import { Link, useNavigate, useRouter } from "@tanstack/react-router";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "../ui/dialog";
import { AdminButton, Situation } from "./common";
import { createAdminCase } from "../../admin/case-functions";
import type { CaseListPage } from "../../admin/case-contracts";
import { dateLabel } from "../../admin/format";
import { defaultFilters } from "../../admin/contracts";
import { TrashAction } from "./TrashAction";

export function CaseList({ data }: { data: CaseListPage }) {
  const navigate = useNavigate();
  const router = useRouter();
  const [creating, setCreating] = useState(false);
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const createInFlight = useRef(false);
  async function create() {
    if (!title.trim() || busy || createInFlight.current) return;
    createInFlight.current = true;
    setBusy(true);
    setError("");
    try {
      const result = await createAdminCase({ data: { title } });
      if (!result.ok) return setError(result.error.message);
      await navigate({
        to: "/admin/cases/$contentId",
        params: { contentId: result.data.id },
        search: defaultFilters,
      });
    } catch {
      setError("Não foi possível criar o case.");
    } finally {
      createInFlight.current = false;
      setBusy(false);
    }
  }
  return (
    <>
      <header className="mb-8 flex flex-wrap items-end justify-between gap-5 border-b border-rule pb-6">
        <div>
          <p className="chapter-marker text-brand-accent">Repertório</p>
          <h1 className="mt-2 font-display text-4xl">Cases</h1>
        </div>
        <AdminButton primary onClick={() => setCreating(true)}>
          Novo case
        </AdminButton>
      </header>
      {data.items.length ? (
        <div className="border-t border-foreground">
          {data.items.map((item) => (
            <article
              key={item.id}
              className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 border-b border-rule py-5 lg:grid-cols-[minmax(0,1fr)_220px_190px_170px_48px]"
            >
              <div className="min-w-0">
                <Link
                  to="/admin/cases/$contentId"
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
              <span className="col-span-2 text-sm lg:col-span-1">
                {item.primaryOrganizationName ?? "Sem organização"}
              </span>
              <span className="col-span-2 lg:col-span-1">
                <Situation value={item.situation} />
              </span>
              <time
                dateTime={item.lastActivity}
                className="col-span-2 text-sm text-muted-foreground lg:col-span-1"
              >
                {dateLabel(item.lastActivity)}
              </time>
              <div className="row-start-1 justify-self-end lg:col-start-5">
                <TrashAction
                  entityType="case"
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
          <p className="mb-5">
            O primeiro case começa por uma história real e uma organização persistente.
          </p>
          <AdminButton primary onClick={() => setCreating(true)}>
            Novo case
          </AdminButton>
        </section>
      )}
      {data.total > data.limit ? (
        <p className="mt-5 text-sm text-muted-foreground">
          Mostrando os {data.limit} cases com atividade mais recente, de {data.total}.
        </p>
      ) : null}
      <Dialog open={creating} onOpenChange={(open) => !busy && setCreating(open)}>
        <DialogContent className="rounded-none sm:rounded-none">
          <DialogHeader>
            <DialogTitle>Novo case</DialogTitle>
            <DialogDescription>
              O título pode ser provisório. A organização e a narrativa entram no editor.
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
          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}
          <div className="flex justify-end gap-3">
            <AdminButton disabled={busy} onClick={() => setCreating(false)}>
              Cancelar
            </AdminButton>
            <AdminButton primary disabled={busy || !title.trim()} onClick={() => void create()}>
              {busy ? "Criando…" : "Criar case"}
            </AdminButton>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
