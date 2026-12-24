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
export const PHONE_FINE_PRINT = "Phone mode: Covered calls the number you give, once, now. Rosa and Grace follow a script. Your number is used for this call only and erased when the run ends. The run's words are kept for 7 days, and anyone with its link can read them.";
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
/** Why, when Twilio said so: error 21216, this account (registered outside the US) may not call +1 numbers. */
export const PHONE_US_BLOCKED = "Twilio refused this call (error 21216): Covered's Twilio account can't call +1 numbers. You can call Covered instead.";
export const PHONE_US_BLOCKED_ACTION = "Call Covered instead";

/** Call-in mode (2026-12-18): the judge calls the agency number and plays Lan, the caregiver who calls in sick. */
export const CHOICE_CALL_IN = "Call Covered";
export const CALL_IN_LEAD = "You're Lan, a caregiver, and you're sick today. Call Covered and tell it you can't make your shift.";
export const CALL_IN_STEPS_LABEL = "What happens on the call";
export const CALL_IN_STEPS = [
  "Covered answers and asks for the access code. Enter it on your keypad and press #, or say it.",
  "You're Lan. Tell Covered you're sick and can't make your shift, and say yes when it checks which one.",
  "Covered calls Minh, Rosa and Grace at once. They follow a script, so no other phone rings.",
  "Stay on the line: Covered tells you who's covering, reads you a receipt code, then hangs up.",
] as const;
export const CALL_IN_RECEIPT = "Call-in mode: you called Covered";
export const CALL_IN_SOURCE_LABEL = "Your call was real. Minh, Rosa and Grace were simulated, so no other phone rang.";
/** After the call: Covered sends no texts, so the receipt opens with the six digits it reads out. */
export const RECEIPT_CODE_LABEL = "Receipt code";
export const RECEIPT_CODE_HINT = "After your call, enter the six digits Covered read to you.";
export const RECEIPT_CODE_BUTTON = "Open my receipt";
export const RECEIPT_CODE_SHORT = "The receipt code has six digits.";
export const RECEIPT_CODE_WRONG = "No receipt has that code. Check the six digits; receipts are kept for 7 days.";
export const RECEIPT_CODE_TRIES = "Too many wrong receipt codes today. Try again tomorrow.";
export const CALL_IN_FINE_PRINT = "Call-in mode: you call Covered. It never calls you back and sends no texts. The access code comes from the team. Covered keeps your number only as a one-way hash, for the daily limits, and the call's words for 7 days.";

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
