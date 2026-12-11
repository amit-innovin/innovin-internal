// Confetti for rare wins (10K steps, a birthday, all done for the day). Never on routine taps.
const COLORS = ["#006493", "#2E7D4F", "#E7A33E", "#E2605A", "#8E6BBF"];
const PIECES = 24;
const MS = 1200;

export function celebrate(at?: HTMLElement): void {
  if (typeof document === "undefined" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const r = at?.getBoundingClientRect();
  const originX = r ? r.left + r.width / 2 : window.innerWidth / 2;
  const originY = r ? r.top + r.height / 2 : window.innerHeight / 3;
  for (let i = 0; i < PIECES; i++) {
    const el = document.createElement("span");
    el.className = "m3-confetti";
    el.setAttribute("aria-hidden", "true");
    Object.assign(el.style, {
      position: "fixed", left: `${originX}px`, top: `${originY}px`, width: "8px", height: "12px", borderRadius: "2px",
      background: COLORS[i % COLORS.length], pointerEvents: "none", zIndex: "9999",
    });
    document.body.appendChild(el);
    const dx = (Math.random() - 0.5) * 320, dy = 160 + Math.random() * 260, spin = (Math.random() - 0.5) * 720;
    el.animate(
      [
        { transform: "translate(0,0) rotate(0deg)", opacity: 1 },
        { transform: `translate(${dx}px,${dy}px) rotate(${spin}deg)`, opacity: 0 },
      ],
      { duration: MS, easing: "cubic-bezier(.2,.6,.4,1)", fill: "forwards", delay: Math.random() * 150 },
    ).onfinish = () => el.remove();
  }
}
