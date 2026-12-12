// A number whose digits roll to the new value. For steps, picks, votes and Wi-Fi speeds; never for leave balances.
// unit is spoken after the number ("2,500 steps today"); the caller draws it visibly.
// Under reduced motion m3.css limits transitions to opacity, so the columns simply jump.
import { digitCells } from "@/lib/digits";

export function RollingNumber({ value, className, unit }: { value: number; className?: string; unit?: string }) {
  const cells = digitCells(value);
  return (
    <span className={className} style={{ display: "inline-flex", fontVariantNumeric: "tabular-nums" }}>
      <span className="sr-only">{new Intl.NumberFormat("en-IN").format(value)}{unit ? ` ${unit}` : ""}</span>
      {cells.map((c) =>
        c.digit === null ? (
          <span key={c.key} aria-hidden="true">{c.char}</span>
        ) : (
          <span key={c.key} aria-hidden="true" style={{ display: "inline-block", height: "1.15em", lineHeight: "1.15em", overflow: "hidden" }}>
            <span style={{ display: "flex", flexDirection: "column", transform: `translateY(${-c.digit * 1.15}em)`, transition: "transform var(--m3-dur) var(--m3-spring)" }}>
              {Array.from({ length: 10 }, (_, n) => <span key={n} style={{ height: "1.15em" }}>{n}</span>)}
            </span>
          </span>
        ),
      )}
    </span>
  );
}
