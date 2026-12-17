/** Motion tokens in milliseconds; tokens.css carries the same values as --dur-*. Every motion means a state. */
export const DURATION = {
  instant: 90,
  quick: 160,
  base: 240,
  slow: 420,
  story: 720,
  /** The Snap (spec §3.1): about 1.2 s, once. */
  snap: 1200,
  /** Under prefers-reduced-motion every transition becomes a crossfade of this length. */
  reduced: 120,
  /** Hold to confirm (spec §2.2): the timer decides, not the animation. */
  hold: 600,
  /** The spring's settle time (stiffness 380, damping 32, mass 1). */
  spring: 442,
  /** The yes that settles (spec §3.3): up over `quick`, then the spring back. */
  settle: 600,
  /** One half-swing of a ringing phone; alternate makes a full swing every 500 ms (2 Hz, spec §3.3). */
  ring: 250,
  /** A loading shimmer's half-breath. */
  breathe: 1600,
} as const;

export const EASING = {
  outExpo: "cubic-bezier(0.16, 1, 0.3, 1)",
  inOutSine: "cubic-bezier(0.37, 0, 0.63, 1)",
  /** The spring above, sampled at 25 points (max overshoot 1.0104). */
  spring: "linear(0, 0.055, 0.178, 0.321, 0.469, 0.602, 0.714, 0.804, 0.871, 0.921, 0.957, 0.981, 0.995, 1.004, 1.009, 1.01, 1.01, 1.009, 1.008, 1.006, 1.005, 1.003, 1.002, 1.002, 1)",
} as const;
