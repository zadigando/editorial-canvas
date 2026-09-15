import type { EventOccurrence } from "../../content/domain/archive";

type Precision = EventOccurrence["precision"];

const precisionLabels: Record<Precision, string> = { year: "Ano", month: "Mês", day: "Dia" };

function emptyOccurrence(precision: Precision): EventOccurrence {
  return { precision, start: "" };
}

function sanitizeYear(raw: string) {
  return raw.replace(/\D/g, "").slice(0, 4);
}

/**
 * Precision selector (Ano/Mês/Dia) + start/end inputs whose type matches the
 * chosen precision exactly (YYYY text / <input type="month"> / <input
 * type="date">), so the value the browser produces is already in the exact
 * string shape eventOccurrenceSchema expects — this component never invents
 * a looser client format and relies on the server as validation authority.
 * Changing precision always clears both start and end rather than
 * reinterpreting a more precise value into a coarser one (e.g. a chosen day
 * must never silently become just its month).
 */
export function OccurrenceEditor({
  value,
  onChange,
  disabled = false,
}: {
  value: EventOccurrence;
  onChange: (next: EventOccurrence) => void;
  disabled?: boolean;
}) {
  const inputType =
    value.precision === "month" ? "month" : value.precision === "day" ? "date" : null;

  function setPrecision(precision: Precision) {
    if (precision === value.precision) return;
    onChange(emptyOccurrence(precision));
  }
  function setStart(raw: string) {
    const start = value.precision === "year" ? sanitizeYear(raw) : raw;
    onChange({ ...value, start } as EventOccurrence);
  }
  function setEnd(raw: string) {
    if (!raw) {
      const { end: _drop, ...rest } = value;
      onChange(rest as EventOccurrence);
      return;
    }
    const end = value.precision === "year" ? sanitizeYear(raw) : raw;
    onChange({ ...value, end } as EventOccurrence);
  }

  return (
    <fieldset className="mb-8 grid gap-6 md:grid-cols-3" disabled={disabled}>
      <legend className="sr-only">Quando o evento acontece</legend>
      <label className="text-sm font-semibold">
        Precisão
        <select
          value={value.precision}
          disabled={disabled}
          onChange={(event) => setPrecision(event.target.value as Precision)}
          className="mt-2 min-h-11 w-full border border-rule bg-background px-3 font-normal"
        >
          {(Object.keys(precisionLabels) as Precision[]).map((precision) => (
            <option key={precision} value={precision}>
              {precisionLabels[precision]}
            </option>
          ))}
        </select>
      </label>
      <label className="text-sm font-semibold">
        Início
        {value.precision === "year" ? (
          <input
            value={value.start}
            disabled={disabled}
            inputMode="numeric"
            placeholder="AAAA"
            maxLength={4}
            required
            onChange={(event) => setStart(event.target.value)}
            className="mt-2 min-h-11 w-full border border-rule px-3 font-normal"
          />
        ) : (
          <input
            type={inputType ?? "text"}
            value={value.start}
            disabled={disabled}
            required
            onChange={(event) => setStart(event.target.value)}
            className="mt-2 min-h-11 w-full border border-rule px-3 font-normal"
          />
        )}
      </label>
      <label className="text-sm font-semibold">
        Término <span className="font-normal text-muted-foreground">(opcional)</span>
        {value.precision === "year" ? (
          <input
            value={value.end ?? ""}
            disabled={disabled}
            inputMode="numeric"
            placeholder="AAAA"
            maxLength={4}
            onChange={(event) => setEnd(event.target.value)}
            className="mt-2 min-h-11 w-full border border-rule px-3 font-normal"
          />
        ) : (
          <input
            type={inputType ?? "text"}
            value={value.end ?? ""}
            disabled={disabled}
            onChange={(event) => setEnd(event.target.value)}
            className="mt-2 min-h-11 w-full border border-rule px-3 font-normal"
          />
        )}
      </label>
    </fieldset>
  );
}
