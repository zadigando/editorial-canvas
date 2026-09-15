import { createFileRoute, Link, Outlet } from "@tanstack/react-router";
import { ExternalLink } from "lucide-react";
import { loadAdminSession } from "../admin/functions";
import { parseContentFilters } from "../admin/contracts";
import { AdminFailure, AdminLoading } from "../components/admin/common";

export const Route = createFileRoute("/admin")({
  validateSearch: parseContentFilters,
  loader: () => loadAdminSession(),
  staleTime: 0,
  gcTime: 0,
  head: () => ({
    meta: [{ title: "Conteúdos — MM Editorial" }, { name: "robots", content: "noindex, nofollow" }],
  }),
  component: AdminLayout,
  pendingComponent: AdminLoading,
  errorComponent: () => <AdminFailure />,
});

function AdminLayout() {
  const session = Route.useLoaderData();
  const search = parseContentFilters(Route.useSearch());
  return (
    <div className="min-h-screen bg-background font-sans">
      <header className="border-b border-rule">
        <div className="mx-auto flex min-h-16 max-w-[1248px] flex-wrap items-center gap-x-7 gap-y-2 px-5 py-3 md:px-8">
          <Link to="/admin" search={search} aria-label="MM Editorial — Conteúdos">
            <img src="/logo-mm.png" alt="MM Editorial" className="h-7 w-auto" />
          </Link>
          <nav aria-label="Administração" className="flex items-center gap-5">
            <Link
              to="/admin"
              search={search}
              activeOptions={{ exact: true }}
              activeProps={{ className: "border-b-2 border-brand pb-1 text-sm font-semibold" }}
              inactiveProps={{ className: "pb-1 text-sm font-medium text-muted-foreground" }}
            >
              Conteúdos
            </Link>
            <Link
              to="/admin/clientes"
              search={search}
              activeProps={{ className: "border-b-2 border-brand pb-1 text-sm font-semibold" }}
              inactiveProps={{ className: "pb-1 text-sm font-medium text-muted-foreground" }}
            >
              Clientes
            </Link>
            <Link
              to="/admin/cases"
              search={search}
              activeProps={{ className: "border-b-2 border-brand pb-1 text-sm font-semibold" }}
              inactiveProps={{ className: "pb-1 text-sm font-medium text-muted-foreground" }}
            >
              Cases
            </Link>
            <Link
              to="/admin/eventos"
              search={search}
              activeProps={{ className: "border-b-2 border-brand pb-1 text-sm font-semibold" }}
              inactiveProps={{ className: "pb-1 text-sm font-medium text-muted-foreground" }}
            >
              Eventos
            </Link>
            <Link
              to="/admin/lixeira"
              search={search}
              activeProps={{ className: "border-b-2 border-brand pb-1 text-sm font-semibold" }}
              inactiveProps={{ className: "pb-1 text-sm font-medium text-muted-foreground" }}
            >
              Lixeira
            </Link>
          </nav>
          <div className="ml-auto flex flex-wrap items-center gap-5">
            {session.ok && (
              <span
                className="max-w-[220px] truncate text-sm text-muted-foreground"
                title={session.data.email}
              >
                {session.data.email}
              </span>
            )}
            <Link
              to="/"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-sm"
            >
              Ver site <ExternalLink className="size-3.5" aria-hidden />
            </Link>
          </div>
        </div>
      </header>
      <main id="admin-main" className="mx-auto max-w-[1248px] px-5 py-8 md:px-8">
        {session.ok ? <Outlet /> : <AdminFailure message={session.error.message} />}
      </main>
    </div>
  );
}
