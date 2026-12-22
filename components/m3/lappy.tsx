// Lappy, the laptop mascot, as the canvas draws it. Only where the canvas puts it (Sign in for now).
// Decorative: hidden from assistive tech, so its name never shows or is read out.
export function Lappy({ size = 150, animated = false }: { size?: number; animated?: boolean }) {
  return (
    <svg aria-hidden="true" focusable="false" className={animated ? "lappy lappy-live" : "lappy"} width={size} height={size * (100 / 150)} viewBox="0 0 150 100">
      <rect x="15" y="0" width="120" height="84" rx="14" fill="#006493" />
      <rect x="23" y="8" width="104" height="68" rx="8" fill="#CAE6FF" />
      <g className="lappy-eyes">
        <rect x="56" y="31" width="10" height="14" rx="5" fill="#001E30" />
        <rect x="84" y="31" width="10" height="14" rx="5" fill="#001E30" />
      </g>
      <path d="M62 58h26v0a13 9 0 0 1-26 0z" fill="#001E30" />
      <path d="M0 86h150v4a10 10 0 0 1-10 10H10A10 10 0 0 1 0 90z" fill="#004C70" />
    </svg>
  );
}
