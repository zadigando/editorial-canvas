import { useState, type FormEvent } from "react";
import { Link, useNavigate, useRouter, useRouterState } from "@tanstack/react-router";
import { Plus, Search } from "lucide-react";
import { Input } from "../ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "../ui/table";
import {
  defaultFilters,
  kindLabels,
  situationLabels,
  type ContentItem,
  type ContentFilters,
} from "../../admin/contracts";
import { AdminButton, Situation } from "./common";
import { dateLabel } from "../../admin/format";
import { NewContentDialog } from "./NewContentDialog";
import { TrashAction } from "./TrashAction";

export function ContentList({
  data,
  filters,
}: {
  data: { items: ContentItem[]; total: number; limit?: number };
  filters: ContentFilters;
}) {
  const navigate = useNavigate();
  const router = useRouter();
  const loading = useRouterState({ select: (state) => state.isLoading });
  const [creating, setCreating] = useState(false);
  const [query, setQuery] = useState(filters.q);
  function update(values: Partial<ContentFilters>) {
    void navigate({ to: "/admin", search: { ...filters, ...values }, replace: true });
  }
  function search(event: FormEvent) {
    event.preventDefault();
    update({ q: query });
  }
  return (
    <>
      <div className="mb-7 flex flex-wrap items-center justify-between gap-4">
        <h1 className="font-display text-3xl font-medium md:text-4xl">Conteúdos</h1>
        <AdminButton primary onClick={() => setCreating(true)}>
          <Plus aria-hidden /> Novo conteúdo
        </AdminButton>
      </div>
      <div className="mb-6 flex flex-wrap items-end gap-3 border-y border-rule py-4">
        <form onSubmit={search} className="min-w-[220px] flex-1">
          <label htmlFor="content-search" className="mb-2 block text-sm">
            Buscar conteúdo
          </label>
          <div className="flex">
            <Input
              id="content-search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Título ou resumo"
              maxLength={200}
              className="h-10 rounded-none shadow-none"
            />
            <AdminButton type="submit" aria-label="Buscar" className="border-l-0 px-3">
              <Search aria-hidden />
            </AdminButton>
          </div>
        </form>
        <Filter
          label="Tipo"
          value={filters.kind}
          onChange={(value) => update({ kind: value as ContentFilters["kind"] })}
          options={{ all: "Todos", ...kindLabels }}
        />
        <Filter
          label="Situação"
          value={filters.situation}
          onChange={(value) => update({ situation: value as ContentFilters["situation"] })}
          options={{ all: "Todas", ...situationLabels }}
          wide
        />
        <Filter
          label="Ordenar por"
          value={filters.sort}
          onChange={(value) => update({ sort: value as ContentFilters["sort"] })}
          options={{ activity: "Última atividade", title: "Título (A–Z)" }}
        />
      </div>
      {data.limit && data.total > data.limit && (
        <p role="status" className="mb-4 text-sm text-muted-foreground">
          Busca, filtros e ordenação abrangem os {data.limit} conteúdos de atividade mais recente,
          de um total de {data.total}.
        </p>
      )}
      {loading && (
        <p role="status" className="mb-4 text-sm text-muted-foreground">
          Atualizando lista…
        </p>
      )}
      {data.items.length ? (
        <>
          <p className="mb-3 text-sm text-muted-foreground">
            {data.items.length} {data.items.length === 1 ? "conteúdo" : "conteúdos"}
          </p>
          <Table className="table-fixed text-sm">
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="w-[44%] pl-0 font-medium text-foreground md:w-[40%]">
                  Título
                </TableHead>
                <TableHead className="hidden w-[10%] font-medium text-foreground md:table-cell">
                  Tipo
                </TableHead>
                <TableHead className="w-[42%] font-medium text-foreground md:w-[24%]">
                  Situação
                </TableHead>
                <TableHead className="hidden w-[18%] pr-0 font-medium text-foreground md:table-cell">
                  Última atividade
                </TableHead>
                <TableHead className="w-[14%] pr-0 text-right md:w-[8%]">
                  <span className="sr-only">Ações</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.items.map((item) => (
                <TableRow key={item.id} className="hover:bg-surface/60">
                  <TableCell className="py-5 pl-0 align-top">
                    <Link
                      to="/admin/conteudos/$contentId"
                      params={{ contentId: item.id }}
                      search={filters}
                      preload={false}
                      className="break-words text-base font-semibold leading-snug hover:text-brand-accent"
                    >
                      {item.title}
                    </Link>
                    <div className="mt-2 text-sm text-muted-foreground md:hidden">
                      {kindLabels[item.kind]} · {dateLabel(item.lastActivity)}
                    </div>
                  </TableCell>
                  <TableCell className="hidden align-top pt-5 md:table-cell">
                    {kindLabels[item.kind]}
                  </TableCell>
                  <TableCell className="align-top pt-5">
                    <Situation value={item.situation} />
                  </TableCell>
                  <TableCell className="hidden align-top pt-5 pr-0 text-muted-foreground md:table-cell">
                    <time dateTime={item.lastActivity}>{dateLabel(item.lastActivity)}</time>
                  </TableCell>
                  <TableCell className="align-top pt-4 pr-0 text-right">
                    <TrashAction
                      entityType="article"
                      id={item.id}
                      label={item.title}
                      situation={item.situation}
                      onChanged={() => router.invalidate()}
                      onReconcile={() => router.invalidate()}
                    />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </>
      ) : (
        <section className="border-b border-rule py-14 text-center">
          <p className="mx-auto mb-5 max-w-md text-base leading-relaxed">
            {data.total === 0
              ? "Seu primeiro conteúdo começa aqui. Crie um release ou um artigo para o blog."
              : "Nenhum conteúdo encontrado."}
          </p>
          {data.total === 0 ? (
            <AdminButton primary onClick={() => setCreating(true)}>
              Novo conteúdo
            </AdminButton>
          ) : (
            <AdminButton
              onClick={() => {
                setQuery("");
                update(defaultFilters);
              }}
            >
              Limpar filtros
            </AdminButton>
          )}
        </section>
      )}
      {creating && (
        <NewContentDialog open={creating} onOpenChange={setCreating} filters={filters} />
      )}
    </>
  );
}

function Filter({
  label,
  value,
  options,
  onChange,
  wide = false,
}: {
  label: string;
  value: string;
  options: Record<string, string>;
  onChange: (value: string) => void;
  wide?: boolean;
}) {
  return (
    <div className={wide ? "w-[230px] max-w-full" : "w-[170px] max-w-full"}>
      <label className="mb-2 block text-sm" htmlFor={`filter-${label}`}>
        {label}
      </label>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger id={`filter-${label}`} className="h-10 rounded-none text-sm shadow-none">
          <SelectValue />
        </SelectTrigger>
        <SelectContent className="rounded-none">
          {Object.entries(options).map(([key, text]) => (
            <SelectItem key={key} value={key}>
              {text}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
