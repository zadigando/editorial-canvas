import { Link, useRouter } from "@tanstack/react-router";
import { Button, type ButtonProps } from "../ui/button";
import { situationLabels, type EditorialSituation } from "../../admin/contracts";
import { cn } from "../../lib/utils";

export function AdminButton({
  primary = false,
  className,
  ...props
}: ButtonProps & { primary?: boolean }) {
  return (
    <Button
      variant="outline"
      className={cn(
        "min-h-10 rounded-none px-4 text-sm shadow-none",
        primary &&
          "border-foreground bg-foreground text-background hover:bg-foreground/85 hover:text-background",
        className,
      )}
      {...props}
    />
  );
}
export function Situation({ value }: { value: EditorialSituation }) {
  return (
    <span
      className={cn(
        "inline-flex items-baseline gap-2 text-sm leading-snug",
        value === "changes" && "text-brand-accent",
        value === "withdrawn" && "text-muted-foreground",
      )}
    >
      <span
        aria-hidden
        className={cn(
          "h-1.5 w-1.5 shrink-0",
          value === "published"
            ? "bg-foreground"
            : value === "changes"
              ? "bg-brand"
              : "border border-current",
        )}
      />
      {situationLabels[value]}
    </span>
  );
}
/** Shared "confirm accessibility + usage rights" pair, used anywhere a
 * native-image upload needs the same two-checkbox review gate (today:
 * OrganizationLogoEditor and OrganizationHighlightsEditor's per-item
 * replace flow) — one component, not a second copy of the same markup. */
export function MediaReviewChecks({
  rights,
  accessibility,
  disabled,
  setRights,
  setAccessibility,
}: {
  rights: boolean;
  accessibility: boolean;
  disabled: boolean;
  setRights: (value: boolean) => void;
  setAccessibility: (value: boolean) => void;
}) {
  return (
    <div className="space-y-3 text-sm">
      <label className="flex gap-3">
        <input
          type="checkbox"
          checked={accessibility}
          disabled={disabled}
          onChange={(event) => setAccessibility(event.target.checked)}
        />
        Revisei a descrição acessível desta imagem.
      </label>
      <label className="flex gap-3">
        <input
          type="checkbox"
          checked={rights}
          disabled={disabled}
          onChange={(event) => setRights(event.target.checked)}
        />
        A MM Editorial tem direito de usar este arquivo.
      </label>
    </div>
  );
}
export function AdminFailure({ message }: { message?: string }) {
  const router = useRouter();
  return (
    <section className="mx-auto max-w-xl py-12" role="alert">
      <h1 className="mb-3 text-2xl font-semibold">Não foi possível abrir esta página</h1>
      <p className="mb-6 leading-relaxed text-muted-foreground">
        {message ?? "Houve uma falha ao carregar os dados. Tente novamente."}
      </p>
      <div className="flex flex-wrap gap-3">
        <AdminButton onClick={() => void router.invalidate()}>Tentar novamente</AdminButton>
        <AdminButton asChild>
          <Link to="/">Voltar ao site</Link>
        </AdminButton>
      </div>
    </section>
  );
}
export function AdminLoading() {
  return (
    <p role="status" className="py-12 text-base text-muted-foreground">
      Carregando conteúdos…
    </p>
  );
}
