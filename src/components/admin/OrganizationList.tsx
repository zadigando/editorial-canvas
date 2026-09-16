import { useState } from "react";
import { Link, useNavigate, useRouter } from "@tanstack/react-router";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "../ui/dialog";
import { AdminButton, Situation } from "./common";
import { createAdminOrganization } from "../../admin/organization-functions";
import type { OrganizationListPage } from "../../admin/organization-contracts";
import { dateLabel } from "../../admin/format";
import { defaultFilters } from "../../admin/contracts";
import { TrashAction } from "./TrashAction";

export function OrganizationList({ data }: { data: OrganizationListPage }) {
  const navigate = useNavigate();
  const router = useRouter();
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function create() {
    if (!name.trim() || busy) return;
    setBusy(true);
    setError("");
    const result = await createAdminOrganization({ data: { name } });
    setBusy(false);
    if (!result.ok) return setError(result.error.message);
    await navigate({
      to: "/admin/clientes/$contentId",
      params: { contentId: result.data.id },
      search: defaultFilters,
    });
  }
  return (
    <>
      <header className="mb-8 flex flex-wrap items-end justify-between gap-5 border-b border-rule pb-6">
        <div>
          <p className="chapter-marker text-brand-accent">Arquivo editorial</p>
          <h1 className="mt-2 font-display text-4xl">Clientes</h1>
        </div>
        <AdminButton primary onClick={() => setCreating(true)}>
          Nova organização
        </AdminButton>
      </header>
      {data.items.length ? (
        <div className="border-t border-foreground">
          {data.items.map((item) => (
            <article
              key={item.id}
              className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 border-b border-rule py-5 md:grid-cols-[minmax(0,1fr)_240px_180px_48px] md:items-start"
            >
              <div className="min-w-0">
                <Link
                  to="/admin/clientes/$contentId"
                  params={{ contentId: item.id }}
                  search={defaultFilters}
                  className="text-lg font-semibold hover:text-brand-accent"
                >
                  {item.name}
                </Link>
                {item.summary ? (
                  <p className="mt-2 line-clamp-2 text-sm text-muted-foreground">{item.summary}</p>
                ) : null}
              </div>
              <span className="col-span-2 md:col-span-1">
                <Situation value={item.situation} />
              </span>
              <time
                dateTime={item.lastActivity}
                className="col-span-2 text-sm text-muted-foreground md:col-span-1"
              >
                {dateLabel(item.lastActivity)}
              </time>
              <div className="row-start-1 justify-self-end md:col-start-4">
                <TrashAction
                  entityType="organization"
                  id={item.id}
                  label={item.name}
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
            Cadastre a primeira organização para começar o arquivo de clientes.
          </p>
          <AdminButton primary onClick={() => setCreating(true)}>
            Nova organização
          </AdminButton>
        </section>
      )}
      {data.total > data.limit ? (
        <p className="mt-5 text-sm text-muted-foreground">
          Mostrando as {data.limit} organizações com atividade mais recente, de {data.total}.
        </p>
      ) : null}
      <Dialog open={creating} onOpenChange={(open) => !busy && setCreating(open)}>
        <DialogContent className="rounded-none sm:rounded-none">
          <DialogHeader>
            <DialogTitle>Nova organização</DialogTitle>
            <DialogDescription>
              O vínculo com a MM Editorial começa como não classificado.
            </DialogDescription>
          </DialogHeader>
          <label className="text-sm">
            Nome
            <input
              autoFocus
              value={name}
              maxLength={500}
              disabled={busy}
              onChange={(event) => setName(event.target.value)}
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
            <AdminButton primary disabled={busy || !name.trim()} onClick={() => void create()}>
              {busy ? "Criando…" : "Criar organização"}
            </AdminButton>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
