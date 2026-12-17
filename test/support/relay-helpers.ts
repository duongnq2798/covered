const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export const until = async (pred: () => boolean, ms = 4000, what = "condition") => {
  const t0 = performance.now();
  while (!pred()) { if (performance.now() - t0 > ms) throw new Error(`${what} not met within ${ms} ms`); await new Promise((r) => setTimeout(r, 10)); }
};
/**
 * On a real call Twilio speaks the welcome greeting before the caller can answer it, so the session has bound its engine
 * by then; the server drops a prompt that arrives before that. A test caller waits the greeting out the same way.
 */
export const greetingPlays = () => sleep(150);
/** TwiML attribute text as it will be spoken (the welcome greeting is XML-escaped). */
export const unxml = (s: string) => s.replace(/&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
export const paramOf = (xml: string, name: string) => new RegExp(`<Parameter name="${name}" value="([^"]+)"/>`).exec(xml)?.[1] ?? "";
