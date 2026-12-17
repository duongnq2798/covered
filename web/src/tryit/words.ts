import type { TryRefusalReason } from "@shared/api";

export const TEXT_MODE = "Text mode: no phone rang";
export const CARD_TITLE = "Be the replacement";
export const CARD_LEAD = "You're Minh, a caregiver. Lan just called in sick, and Covered is calling people who could cover her shift. When your phone rings, answer it.";
export const CARD_FINE_PRINT = "Text mode: you type, Covered answers. No phone rings. Your run is kept for 7 days, and anyone with its link can read it.";
export const NETWORK_ERROR = "Covered could not be reached. Check your connection, then try again.";

export const PHONE_MODE = "Phone mode: Covered called your phone";
export const PHONE_MODE_RECEIPT = "Phone mode: Covered called the judge's phone";
/** The shift card's source label on a phone run's Board: the lanes stay "sim", and one call is real (never "Real calls"). */
export const PHONE_SOURCE_LABEL = "Minh's call is real. Rosa and Grace are simulated.";
export const CHOICE_LEGEND = "How do you want to play?";
export const CHOICE_TYPE = "Type";
export const CHOICE_PHONE = "Call my phone";
export const PHONE_FINE_PRINT = "Phone mode: Covered calls the number you give, once, now. Rosa and Grace are played by AI. Your number is used for this call only and erased when the run ends. The run's words are kept for 7 days, and anyone with its link can read them.";
export const PHONE_CONSENT = "This is my phone, and I agree to get one call from Covered now.";
export const PHONE_STATES = {
  waiting: "Covered is about to call your phone",
  ringing: "Covered is calling your phone",
  talking: "On the call",
  ended: "Call ended",
  missed: "Missed call",
  dropped: "The call dropped",
} as const;
/** Minh's call failed before it ever connected (the carrier refused it, or the line was at its call limit). */
export const PHONE_NOT_THROUGH = "The call didn't go through";

/** The same words the server sends (src/web/try-routes.ts tryRefusalMessage); the server's own message wins when it sends one. */
export const REFUSAL_COPY: Record<TryRefusalReason, string> = {
  phone_off: "Phone mode is off right now. Try text mode.",
  bad_code: "That access code isn't right.",
  code_tries: "Too many wrong access codes today. Try text mode, or come back tomorrow.",
  consent: "Tick the box to confirm this is your phone.",
  bad_number: "That number can't be called. Check it, or try text mode.",
  country: "Phone mode can't call that country. Pick one from the list, or try text mode.",
  daily_budget: "Today's live demo budget is used up. Watch a recorded run, or come back after midnight UTC.",
  ip_limit: "You've tried it a few times today. Watch a recorded run, or come back tomorrow.",
  number_limit: "That number has had its calls for today. Try text mode, or come back tomorrow.",
  phone_daily_limit: "Today's phone calls are used up. Try text mode, or come back after midnight UTC.",
  busy: "A few people are trying it right now. Try again in a minute.",
};
