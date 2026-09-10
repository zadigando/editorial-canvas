import { useRef, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "../ui/dialog";
import { AdminButton, Situation } from "./common";
import { createAdminCase } from "../../admin/case-functions";
import type { CaseListPage } from "../../admin/case-contracts";
import { dateLabel } from "../../admin/format";
import { defaultFilters } from "../../admin/contracts";

export function CaseList({ data }: { data: CaseListPage }) {
  const navigate = useNavigate();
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
              className="grid gap-3 border-b border-rule py-5 md:grid-cols-[1fr_220px_190px_170px]"
            >
              <div>
                <Link
                  to="/admin/cases/$contentId"
                  params={{ contentId: item.id }}
                  search={defaultFilters}
                  className="text-lg font-semibold hover:text-brand-accent"
                >
                  {item.title}
                </Link>
                {item.summary ? (
                  <p className="mt-2 line-clamp-2 text-sm text-muted-foreground">{item.summary}</p>
                ) : null}
              </div>
              <span className="text-sm">{item.primaryOrganizationName ?? "Sem organização"}</span>
              <Situation value={item.situation} />
              <time dateTime={item.lastActivity} className="text-sm text-muted-foreground">
                {dateLabel(item.lastActivity)}
              </time>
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
