// Icons the prototype draws itself (lucide has no match).
import { useId } from "react";

// Inhouse Portal brand mark (matches app/icon.svg).
export function InhouseMark({ size = 28 }: { size?: number }) {
  const gradId = useId();
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 64 64" fill="none" style={{ flex: "none" }}>
      <defs>
        <linearGradient id={gradId} x1="6" y1="2" x2="58" y2="62" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#0075AA" />
          <stop offset="1" stopColor="#004C70" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="16" fill={`url(#${gradId})`} />
      <path d="M19.5 47 V27.5 L32 16.5 L44.5 27.5 V47" stroke="#FFFFFF" strokeWidth="5.2" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="32" cy="29.5" r="2.8" fill="#66C2E2" />
      <rect x="29.3" y="35.5" width="5.4" height="13.5" rx="2.7" fill="#66C2E2" />
    </svg>
  );
}

// Speak up: a speech bubble holding a shield, meaning a private message. A megaphone would clash
// with announcements, which already use one.
export function SpeakUpIcon({ size = 24 }: { size?: number }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 4h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H10l-5 4v-4H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1z" />
      <path d="M12 7l3 1.2v2.2c0 1.9-1.3 3.2-3 3.9-1.7-.7-3-2-3-3.9V8.2z" />
    </svg>
  );
}
