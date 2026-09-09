import type { EditorialSituation } from "./contracts.ts";

export function previewMessage(situation: EditorialSituation): string {
  return {
    draft: "Prévia privada — este conteúdo ainda não foi publicado.",
    published: "Prévia privada — o conteúdo salvo corresponde à versão publicada.",
    changes: "Prévia das alterações salvas — o site ainda mostra a versão anterior.",
    withdrawn: "Prévia privada — este conteúdo está retirado do ar.",
  }[situation];
}

export function previewAddress(id: string, version: number): string {
  return `/admin/previa/${encodeURIComponent(id)}?version=${version}`;
}
