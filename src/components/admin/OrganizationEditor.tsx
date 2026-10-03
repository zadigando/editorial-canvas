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
import { OrganizationLogoEditor } from "./OrganizationLogoEditor";
import { OrganizationHighlightsEditor } from "./OrganizationHighlightsEditor";
import type { OrganizationDraftView } from "../../admin/organization-contracts";
import {
  openAdminOrganization,
  publishAdminOrganization,
  saveAdminOrganization,
  withdrawAdminOrganization,
} from "../../admin/organization-functions";
import { dateLabel } from "../../admin/format";
import { defaultFilters } from "../../admin/contracts";
import { TrashAction } from "./TrashAction";
import { reconcileMediaReview, type MediaReviewChoice } from "../../admin/media";

export function OrganizationEditor({ initial }: { initial: OrganizationDraftView }) {
  const navigate = useNavigate();
  const [saved, setSaved] = useState(initial);
  const [name, setName] = useState(initial.name);
  const [summary, setSummary] = useState(initial.summary);
  const [sector, setSector] = useState(initial.sector);
  const [slug, setSlug] = useState(initial.slug);
  const [status, setStatus] = useState(initial.mmRelationship.status);
  const [periodStart, setPeriodStart] = useState(
    initial.mmRelationship.status === "unclassified"
      ? ""
      : (initial.mmRelationship.period?.start ?? ""),
  );
  const [periodEnd, setPeriodEnd] = useState(
    initial.mmRelationship.status === "unclassified"
      ? ""
      : (initial.mmRelationship.period?.end ?? ""),
  );
  const [logo, setLogo] = useState(initial.logo);
  const [logoReview, setLogoReview] = useState(initial.logoReview);
  const [highlights, setHighlights] = useState(initial.highlights);
  const [highlightsReview, setHighlightsReview] = useState(initial.highlightsReview);
  const [body, setBody] = useState(initial.body);
  const [bodyInitial] = useState(initial.body);
  const [bodyReview, setBodyReview] = useState<MediaReviewChoice[]>(initial.bodyReview);
  const [busy, setBusy] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [error, setError] = useState("");
  const [feedback, setFeedback] = useState("");
  const [action, setAction] = useState<"publish" | "withdraw" | null>(null);
  const inFlight = useRef(false);
  const snapshot = {
    name,
    summary,
    sector,
    slug,
    status,
    periodStart,
    periodEnd,
    logo,
    logoReview,
    highlights,
    highlightsReview,
    body,
    bodyReview,
  };
  const savedSnapshot = {
    name: saved.name,
    summary: saved.summary,
    sector: saved.sector,
    slug: saved.slug,
    status: saved.mmRelationship.status,
    periodStart:
      saved.mmRelationship.status === "unclassified"
        ? ""
        : (saved.mmRelationship.period?.start ?? ""),
    periodEnd:
      saved.mmRelationship.status === "unclassified"
        ? ""
        : (saved.mmRelationship.period?.end ?? ""),
    logo: saved.logo,
    logoReview: saved.logoReview,
    highlights: saved.highlights,
    highlightsReview: saved.highlightsReview,
    body: saved.body,
    bodyReview: saved.bodyReview,
  };
  const dirty = JSON.stringify(snapshot) !== JSON.stringify(savedSnapshot);
  const blocker = useBlocker({
    shouldBlockFn: () => dirty || busy,
    enableBeforeUnload: dirty || busy,
    withResolver: true,
  });

  async function save() {
    if (inFlight.current || conflict || !dirty) return dirty ? null : saved;
    if (!name.trim()) {
      setError("Informe o nome da organização.");
      return null;
    }
    inFlight.current = true;
    setBusy(true);
    setError("");
    setFeedback("");
    try {
      const result = await saveAdminOrganization({
        data: {
          id: saved.id,
          expectedVersion: saved.version,
          name,
          summary,
          sector,
          slug,
          relationshipStatus: status,
          periodStart,
          periodEnd: status === "current" ? "" : periodEnd,
          logo,
          logoReview,
          highlights,
          highlightsReview,
          body,
          bodyReview: bodyReview.map(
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

  function applyServer(next: OrganizationDraftView) {
    setSaved(next);
    setName(next.name);
    setSummary(next.summary);
    setSector(next.sector);
    setSlug(next.slug);
    setStatus(next.mmRelationship.status);
    setPeriodStart(
      next.mmRelationship.status === "unclassified"
        ? ""
        : (next.mmRelationship.period?.start ?? ""),
    );
    setPeriodEnd(
      next.mmRelationship.status === "unclassified" ? "" : (next.mmRelationship.period?.end ?? ""),
    );
    setLogo(next.logo);
    setLogoReview(next.logoReview);
    setHighlights(next.highlights);
    setHighlightsReview(next.highlightsReview);
    setBody(next.body);
    setBodyReview(next.bodyReview);
    setConflict(false);
  }

  async function reload() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await openAdminOrganization({ data: { id: saved.id } });
      if (result.ok) applyServer(result.data);
      else setError(result.error.message);
    } finally {
      setBusy(false);
    }
  }

  async function preview() {
    const tab = window.open("about:blank", "_blank");
    const draft = await save();
    if (!draft) return tab?.close();
    const href = `/admin/previa-cliente/${encodeURIComponent(draft.id)}?version=${draft.version}`;
    if (tab) {
      tab.opener = null;
      tab.location.replace(href);
    } else window.open(href, "_blank", "noopener");
  }

  async function lifecycle() {
    if (!action || dirty || busy) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    const fn = action === "publish" ? publishAdminOrganization : withdrawAdminOrganization;
    try {
      const result = await fn({ data: { id: saved.id, expectedVersion: saved.version } });
      if (!result.ok) return setError(result.error.message);
      if (!result.data.ok) {
        if (result.data.reason === "conflict") setConflict(true);
        else setError(result.data.message);
        return;
      }
      const reopened = await openAdminOrganization({ data: { id: saved.id } });
      if (!reopened.ok)
        return setError("A operação foi concluída. Recarregue a tela para confirmar.");
      applyServer(reopened.data);
      setFeedback(
        action === "withdraw"
          ? "Organização retirada do ar; dados e histórico foram preservados."
          : result.data.changed
            ? "Organização publicada no site."
            : "O site já mostra esta versão.",
      );
    } catch {
      setError("Não foi possível concluir a operação. Tente novamente.");
    } finally {
      inFlight.current = false;
      setBusy(false);
      setAction(null);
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
  return (
    <>
      <div className="sticky top-0 z-20 mb-8 flex flex-wrap items-center justify-between gap-4 border-b border-rule bg-background py-4">
        <Link
          to="/admin/clientes"
          search={defaultFilters}
          className="text-sm hover:text-brand-accent"
        >
          ← Voltar para clientes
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
            entityType="organization"
            id={saved.id}
            label={saved.name}
            situation={saved.situation}
            version={saved.version}
            disabled={dirty || busy || conflict}
            disabledMessage={dirty ? "Salve as alterações antes de excluir." : undefined}
            onChanged={() =>
              navigate({ to: "/admin/clientes", search: defaultFilters, replace: true })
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
      <form onSubmit={submit} className="mx-auto max-w-[850px] pb-12">
        <div className="mb-8">
          <label htmlFor="organization-name" className="mb-3 block text-sm font-semibold">
            Nome
          </label>
          <Textarea
            id="organization-name"
            value={name}
            disabled={busy}
            maxLength={500}
            rows={2}
            required
            onChange={(event) => setName(event.target.value)}
            className="min-h-24 rounded-none p-4 font-display text-3xl"
          />
        </div>
        <div className="mb-8">
          <label htmlFor="organization-summary" className="mb-3 block text-sm font-semibold">
            Resumo <span className="font-normal text-muted-foreground">(opcional)</span>
          </label>
          <Textarea
            id="organization-summary"
            value={summary}
            disabled={busy}
            maxLength={5000}
            rows={5}
            onChange={(event) => setSummary(event.target.value)}
            className="rounded-none p-4"
          />
        </div>
        <div className="mb-8 grid gap-6 md:grid-cols-2">
          <label className="text-sm font-semibold">
            Setor <span className="font-normal text-muted-foreground">(opcional)</span>
            <input
              value={sector}
              disabled={busy}
              maxLength={500}
              onChange={(event) => setSector(event.target.value)}
              className="mt-2 min-h-11 w-full border border-rule px-3 font-normal"
            />
          </label>
          <label className="text-sm font-semibold">
            Endereço público
            <input
              value={slug}
              disabled={busy || saved.slugLocked}
              maxLength={120}
              onChange={(event) =>
                setSlug(event.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""))
              }
              className="mt-2 min-h-11 w-full border border-rule px-3 font-normal"
            />
            {saved.slugLocked ? (
              <span className="mt-2 block text-xs font-normal text-muted-foreground">
                O endereço foi reservado na primeira publicação.
              </span>
            ) : (
              <span className="mt-2 block text-xs font-normal text-muted-foreground">
                /clientes/{slug}
              </span>
            )}
          </label>
        </div>
        <fieldset className="mb-8 border-y border-rule py-5">
          <legend className="text-sm font-semibold">Relação com a MM Editorial</legend>
          <p className="mt-2 text-sm text-muted-foreground">
            Não classificado é o padrão seguro. Só escolha atual ou histórica quando a relação
            estiver confirmada.
          </p>
          <select
            value={status}
            disabled={busy}
            onChange={(event) => {
              const value = event.target.value as typeof status;
              setStatus(value);
              if (value === "unclassified") {
                setPeriodStart("");
                setPeriodEnd("");
              }
              if (value === "current") setPeriodEnd("");
            }}
            className="mt-4 min-h-11 border border-rule bg-background px-3"
          >
            <option value="unclassified">Não classificada</option>
            <option value="current">Cliente atual</option>
            <option value="historical">Relação histórica</option>
          </select>
          {status !== "unclassified" ? (
            <div className="mt-5 grid gap-5 sm:grid-cols-2">
              <label className="text-sm">
                Início <span className="text-muted-foreground">(AAAA, AAAA-MM ou AAAA-MM-DD)</span>
                <input
                  value={periodStart}
                  disabled={busy}
                  onChange={(event) => setPeriodStart(event.target.value)}
                  className="mt-2 min-h-11 w-full border border-rule px-3"
                />
              </label>
              {status === "historical" ? (
                <label className="text-sm">
                  Fim <span className="text-muted-foreground">(mesmas precisões)</span>
                  <input
                    value={periodEnd}
                    disabled={busy}
                    onChange={(event) => setPeriodEnd(event.target.value)}
                    className="mt-2 min-h-11 w-full border border-rule px-3"
                  />
                </label>
              ) : null}
            </div>
          ) : null}
        </fieldset>
        <OrganizationLogoEditor
          logo={logo}
          review={logoReview}
          servingOrigin={saved.servingOrigin ?? ""}
          disabled={busy}
          onChange={(nextLogo, nextReview) => {
            setLogo(nextLogo);
            setLogoReview(nextReview);
          }}
        />
        <OrganizationHighlightsEditor
          highlights={highlights}
          highlightsReview={highlightsReview}
          servingOrigin={saved.servingOrigin ?? ""}
          disabled={busy}
          onChange={(nextHighlights, nextReview) => {
            setHighlights(nextHighlights);
            setHighlightsReview(nextReview);
          }}
        />
        <div className="mt-8">
          <BodyEditor
            initial={bodyInitial}
            disabled={busy}
            servingOrigin={saved.servingOrigin ?? ""}
            review={bodyReview}
            capabilities={{ image: true, embed: false }}
            copy={{
              sectionLabel: "Conteúdo da página",
              fieldLabel: "Conteúdo da página",
              toolbarLabel: "Formatação do conteúdo",
              textboxLabel: "Conteúdo da página do cliente",
              helperText:
                "Cole seu texto mantendo a formatação básica. Imagens aceitam JPEG, PNG ou WebP de até 10 MB; descrição e legenda pertencem somente a esta página. Este conteúdo pertence somente à página deste cliente.",
            }}
            onChange={(nextBody, seed) => {
              setBody(nextBody);
              setBodyReview((current) => reconcileMediaReview(nextBody, null, current, seed));
            }}
          />
        </div>
      </form>
      <details className="mx-auto mb-10 max-w-[850px] border-y border-rule py-4">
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
                {item.current ? <strong>No ar</strong> : null}
              </li>
            ))}
          </ol>
        ) : (
          <p className="mt-4 text-sm text-muted-foreground">
            Esta organização ainda não foi publicada.
          </p>
        )}
      </details>
      <AlertDialog open={!!action} onOpenChange={(open) => !open && !busy && setAction(null)}>
        <AlertDialogContent className="rounded-none sm:rounded-none">
          <AlertDialogHeader>
            <AlertDialogTitle>
              {action === "withdraw" ? "Retirar organização do ar?" : `${publicationLabel}?`}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {action === "withdraw"
                ? "A página deixará de estar disponível. Rascunho, versões e endereço serão preservados."
                : "A versão salva ficará pública no arquivo de clientes."}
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
        onOpenChange={(open) => !open && !busy && blocker.reset?.()}
      >
        <AlertDialogContent className="rounded-none sm:rounded-none">
          <AlertDialogHeader>
            <AlertDialogTitle>Salvar antes de sair?</AlertDialogTitle>
            <AlertDialogDescription>
              Existem alterações não salvas nesta organização.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="flex flex-wrap gap-3">
            <AdminButton
              primary
              disabled={busy || conflict}
              onClick={async () => {
                if (await save()) blocker.proceed?.();
              }}
            >
              Salvar e sair
            </AdminButton>
            <AdminButton disabled={busy} onClick={() => blocker.reset?.()}>
              Continuar editando
            </AdminButton>
            <AdminButton variant="ghost" disabled={busy} onClick={() => blocker.proceed?.()}>
              Sair sem salvar
            </AdminButton>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
