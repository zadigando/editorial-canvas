export function dateLabel(value: string, timeOnly = false) {
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo",
    hour: "2-digit",
    minute: "2-digit",
    ...(timeOnly ? {} : ({ day: "2-digit", month: "2-digit", year: "numeric" } as const)),
  }).format(new Date(value));
}
