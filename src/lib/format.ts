const dateFormatter = new Intl.DateTimeFormat("pt-BR", {
  day: "2-digit",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

const shortFormatter = new Intl.DateTimeFormat("pt-BR", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  timeZone: "UTC",
});

const monthYearFormatter = new Intl.DateTimeFormat("pt-BR", {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

export function formatDate(iso?: string) {
  if (!iso) return undefined;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return undefined;
  return dateFormatter.format(date);
}

export function formatShortDate(iso?: string) {
  if (!iso) return undefined;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return undefined;
  return shortFormatter.format(date);
}

export function formatDateRange(start?: string, end?: string) {
  const a = formatDate(start);
  const b = formatDate(end);
  if (a && b && a !== b) return `${a} – ${b}`;
  return a ?? b;
}

/**
 * Formats a partial-precision date — exactly the "YYYY", "YYYY-MM" or
 * "YYYY-MM-DD" shapes the content model's `partialDate` schema allows
 * (src/content/validation/archive.ts; documented to editors in
 * OrganizationEditor.tsx as "AAAA, AAAA-MM ou AAAA-MM-DD") — into pt-BR
 * public editorial copy, preserving exactly the precision actually known.
 * A year-only value never gains a fabricated day/month ("2018" never
 * becomes "01 de janeiro de 2018"); a year-month value never gains a
 * fabricated day.
 *
 * Builds the Date via Date.UTC() directly rather than parsing a date-only
 * string — the YYYY-MM shape's timezone interpretation has historically
 * differed across JS engines — and formats with timeZone: "UTC", so the
 * calendar day/month/year rendered is always exactly the one stored; no
 * local timezone can shift it forward or back a day.
 *
 * Returns undefined for anything outside those three exact shapes or an
 * impossible calendar date (e.g. "2018-02-30") — callers must not invent a
 * fallback date for invalid input, the same integrity posture formatDate()
 * already takes on a malformed ISO string.
 */
export function formatPartialDate(value?: string): string | undefined {
  if (!value) return undefined;
  const match = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/.exec(value);
  if (!match) return undefined;
  const [, yearText, monthText, dayText] = match;
  if (!monthText) return yearText;
  const year = Number(yearText);
  const month = Number(monthText);
  const day = dayText ? Number(dayText) : 1;
  const date = new Date(Date.UTC(year, month - 1, day));
  const isRealCalendarDate =
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    (!dayText || date.getUTCDate() === day);
  if (!isRealCalendarDate) return undefined;
  return dayText ? dateFormatter.format(date) : monthYearFormatter.format(date);
}

/**
 * Formats a full calendar day (Article.editorialDate's exact YYYY-MM-DD
 * shape — content/validation/archive.ts's calendarDaySchema) as DD/MM/YYYY.
 * Same Date.UTC-construction/verification safety as formatPartialDate's day
 * branch above: built from the parsed year/month/day components and
 * formatted with timeZone: "UTC", so the exact calendar day stored is the
 * exact calendar day rendered, regardless of server/local timezone. Never
 * accepts year-only/year-month input — editorialDate has day precision only.
 */
export function formatCalendarDate(value?: string | null): string | undefined {
  if (!value) return undefined;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return undefined;
  const [, yearText, monthText, dayText] = match;
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const date = new Date(Date.UTC(year, month - 1, day));
  const isRealCalendarDate =
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
  if (!isRealCalendarDate) return undefined;
  return shortFormatter.format(date);
}

/**
 * The public visible/chronological Article date: editorialDate when the
 * selected published revision has one, otherwise the existing publishedAt
 * (first CMS publish) fallback. Never updatedAt — republishing must not make
 * an Article look editorially new. The returned string is safe to hand to
 * formatDate() unchanged: a validated YYYY-MM-DD value and a full ISO
 * timestamp both format identically through formatDate's existing
 * UTC-consistent parse+format (a date-only string's calendar day is
 * spec-guaranteed UTC-interpreted; dateFormatter already renders in
 * timeZone: "UTC" to match, exactly as it already does for publishedAt).
 */
export function publicArticleDate(article: {
  editorialDate?: string | null;
  publishedAt: string;
}): string {
  return article.editorialDate ?? article.publishedAt;
}

export function isUpcoming(iso?: string) {
  if (!iso) return false;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return false;
  return date.getTime() >= Date.now();
}

/** Human-readable Event occurrence, reusing formatPartialDate() above —
 * never a bespoke date parser. Shared (not Admin-only): both the Event
 * editor and the public Event archive/detail pages render this. */
export function occurrenceLabel(occurrence: { start: string; end?: string | undefined }): string {
  const start = formatPartialDate(occurrence.start) ?? occurrence.start;
  const end = occurrence.end ? (formatPartialDate(occurrence.end) ?? occurrence.end) : undefined;
  return end ? `${start} – ${end}` : start;
}
