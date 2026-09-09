import { useState, type FormEvent } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "../ui/dialog";
import { RadioGroup, RadioGroupItem } from "../ui/radio-group";
import { Input } from "../ui/input";
import { AdminButton } from "./common";
import { createAdminDraft } from "../../admin/functions";
import { type ContentKind, type ContentFilters } from "../../admin/contracts";

export function NewContentDialog({
  open,
  onOpenChange,
  filters,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  filters: ContentFilters;
}) {
  const [kind, setKind] = useState<ContentKind>("release");
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const navigate = useNavigate();
  async function create(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (!title.trim()) {
      setError("Informe um título para criar o rascunho.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const result = await createAdminDraft({ data: { kind, title } });
      if (!result.ok) {
        setError(result.error.message);
        return;
      }
      onOpenChange(false);
      await navigate({
        to: "/admin/conteudos/$contentId",
        params: { contentId: result.data.id },
        search: filters,
      });
    } catch {
      setError("Não foi possível confirmar a criação. Confira a lista antes de tentar novamente.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        if (!busy) onOpenChange(value);
      }}
    >
      <DialogContent
        closeLabel="Fechar"
        className="max-w-[min(520px,calc(100vw-32px))] rounded-none border-rule shadow-none sm:rounded-none"
      >
        <DialogHeader>
          <DialogTitle className="text-xl">O que você vai criar?</DialogTitle>
          <DialogDescription>Escolha o tipo e dê um título ao conteúdo.</DialogDescription>
        </DialogHeader>
        <form onSubmit={create} className="mt-2 space-y-6">
          <RadioGroup
            value={kind}
            onValueChange={(value) => setKind(value as ContentKind)}
            disabled={busy}
            aria-label="Tipo de conteúdo"
            className="gap-0 divide-y border-y border-rule"
          >
            {(
              [
                ["release", "Release", "Comunicado ou notícia para a imprensa."],
                ["editorial", "Blog", "Reflexão, análise ou conteúdo editorial."],
              ] as const
            ).map(([value, label, description]) => (
              <label
                key={value}
                htmlFor={`new-${value}`}
                className="flex cursor-pointer items-start gap-3 py-4"
              >
                <RadioGroupItem
                  value={value}
                  id={`new-${value}`}
                  className="mt-1 border-foreground text-foreground"
                />
                <span>
                  <span className="block text-base font-semibold">{label}</span>
                  <span className="mt-1 block text-sm text-muted-foreground">{description}</span>
                </span>
              </label>
            ))}
          </RadioGroup>
          <div>
            <label htmlFor="new-title" className="mb-2 block text-sm font-semibold">
              Título
            </label>
            <Input
              id="new-title"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              maxLength={500}
              disabled={busy}
              autoFocus
              className="h-11 rounded-none shadow-none"
              aria-describedby="new-title-help"
            />
            <p id="new-title-help" className="mt-2 text-sm text-muted-foreground">
              Pode ser provisório.
            </p>
          </div>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <div className="flex flex-wrap justify-end gap-3">
            <AdminButton type="button" disabled={busy} onClick={() => onOpenChange(false)}>
              Cancelar
            </AdminButton>
            <AdminButton primary type="submit" disabled={busy}>
              {busy ? "Criando…" : "Criar rascunho"}
            </AdminButton>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
