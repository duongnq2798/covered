import type { ReactElement } from "react";

export type GlyphName =
  | "block" | "gap" | "lines" | "hatch" | "hold" | "check" | "person" | "strike"
  | "phone" | "ring" | "talk" | "voicemail" | "cross" | "dash" | "clock" | "hourglass"
  | "declined" | "unreached" | "stopped" | "ban" | "hangup" | "arrow" | "scissors" | "play" | "pause" | "dot";

// One stroke language (1.5 px on a 16 px grid, round caps) for every state glyph and icon.
const PATHS: Record<GlyphName, ReactElement> = {
  block: <rect x="2" y="5" width="12" height="6" rx="1.5" fill="currentColor" stroke="none" />,
  gap: <rect x="2" y="5" width="12" height="6" rx="1.5" strokeDasharray="2 2" />,
  lines: <path d="M2 8 14 3M2 8h12M2 8l12 5" />,
  hatch: <><rect x="2" y="5" width="12" height="6" rx="1.5" /><path d="M3 10.5 6.5 5.5M6 10.5l3.5-5" /></>,
  hold: <><rect x="2" y="5" width="12" height="6" rx="1.5" /><circle cx="8" cy="8" r="1" fill="currentColor" /></>,
  check: <path d="M3 8.5 6.5 12 13 4.5" />,
  person: <><circle cx="8" cy="5" r="2.5" /><path d="M3.5 14c0-2.5 2-4.2 4.5-4.2s4.5 1.7 4.5 4.2" /></>,
  strike: <><rect x="2" y="5" width="12" height="6" rx="1.5" /><path d="M1 13 15 3" /></>,
  phone: <><rect x="5" y="2" width="6" height="12" rx="1.5" /><path d="M7.25 11.75h1.5" /></>,
  ring: <><rect x="6" y="3.5" width="4" height="9" rx="1" /><path d="M3.5 5.5a4.5 4.5 0 0 0 0 5M12.5 5.5a4.5 4.5 0 0 1 0 5" /></>,
  talk: <path d="M2.5 3.5h11v7h-6l-3 2.5v-2.5h-2z" />,
  voicemail: <><circle cx="4.5" cy="9" r="2.5" /><circle cx="11.5" cy="9" r="2.5" /><path d="M4.5 11.5h7" /></>,
  cross: <path d="M4 4l8 8M12 4l-8 8" />,
  dash: <path d="M3.5 8h9" />,
  clock: <><circle cx="8" cy="8" r="6" /><path d="M8 4.5V8l2.5 1.5" /></>,
  hourglass: <path d="M4 2.5h8M4 13.5h8M5 2.5c0 3 6 3 6 5.5s-6 2.5-6 5.5M11 2.5c0 3-6 3-6 5.5s6 2.5 6 5.5" />,
  declined: <path d="M3 3.5h10v6H8l-3 2.5V9.5H3z M6 6.5h4" />,
  unreached: <circle cx="8" cy="8" r="5.5" strokeDasharray="2.5 2.5" />,
  stopped: <rect x="4" y="4" width="8" height="8" rx="1.5" />,
  ban: <><circle cx="8" cy="8" r="5.5" /><path d="M4 12 12 4" /></>,
  hangup: <path d="M2 9.5c3.5-3.2 8.5-3.2 12 0l-1.5 2.2-2.6-1V8.8c-1.3-.4-2.9-.4-4.2 0v1.9l-2.6 1z" />,
  arrow: <path d="M2.5 8h10.5M9 4l4 4-4 4" />,
  scissors: <><circle cx="4" cy="4.5" r="2" /><circle cx="4" cy="11.5" r="2" /><path d="M5.6 5.7 14 12M5.6 10.3 14 4" /></>,
  play: <path d="M5 3l8 5-8 5z" fill="currentColor" />,
  pause: <path d="M4.5 3h2.5v10H4.5zM9 3h2.5v10H9z" fill="currentColor" stroke="none" />,
  dot: <circle cx="8" cy="8" r="3" fill="currentColor" stroke="none" />,
};

export function Glyph({ name, size = 16, title }: { name: GlyphName; size?: number; title?: string }) {
  return (
    <svg
      width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden={title ? undefined : true} role={title ? "img" : undefined}
      aria-label={title} focusable="false" data-glyph={name}
    >
      {PATHS[name]}
    </svg>
  );
}

/** The brand mark: a roster block whose gap is filled (spec §2.4). */
export function Mark({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" focusable="false">
      <rect x="2" y="9" width="28" height="14" rx="3" fill="var(--ink)" />
      <rect x="12" y="11" width="10" height="10" rx="2" fill="var(--covered)" />
    </svg>
  );
}
