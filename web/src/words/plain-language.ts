// Spec §3.8: words an agency owner should never meet in a default view. The unit test and the e2e scan
// (web/e2e/plain-language.spec.ts) share this one list. Allowed only inside [data-technical] or [data-engineers].
// A secret link (the owner's invite URL) is not words: it lives in a read-only <input data-copy-value>, whose value is not page text,
// so the scans never read it. It is never put in a text node.

export interface PlainRule { rule: string; pattern: RegExp }

export const PLAIN_RULES: readonly PlainRule[] = [
  // Every engine tool is snake_case (accept_shift, report_callout, set_followup_preference, …); so is every rule type.
  { rule: "tool name", pattern: /\b[a-z]+(?:_[a-z]+)+\b/i },
  { rule: "the word lane", pattern: /\blanes?\b|\bLane\s+\d/ }, // lowercase common noun, or "Lane 2"; a capitalised name ("Lane Smith") is a person,
  { rule: "milliseconds", pattern: /\d\s*ms\b/ }, // case-sensitive: "2 Ms. Lee" is a person,
  { rule: "record id", pattern: /\b(?:cmp|att|bk|po|pr|cg|cl|sh|st|c)_[A-Za-z0-9-]+/ },
  { rule: "call id", pattern: /\bCA[0-9a-f]{32}\b/ },
  { rule: "wave", pattern: /\bwave\s*\d/i },
  { rule: "raw data", pattern: /[{[]\s*"[A-Za-z_]+"\s*:/ },
];

/**
 * A clock time a reader would have to translate: 24-hour ("17:05") or a lone hour with no a.m./p.m. ("5:12", "0:30",
 * final review I5). Not in PLAIN_RULES: the scans that use it leave out durations, which carry their unit in
 * `data-unit` (the timer's "4:08") or `data-duration` (the replay's "0:12 / 0:28"), as well as [data-technical] and [data-engineers].
 * The rule it checks is narrower than the pattern: every time Covered itself writes (the reducer's clock, the evaluate.ts
 * reasons, the catalog's rule sentences) must be spelled, while a time inside free text (a decline reason, the scheduler's
 * words, a line someone said) is deliberately left as written, since "2:30" there may not be a clock time at all
 * (re-review N1). The scans run on the recorded demo run and on engine-written states, which hold no such free-text time;
 * a run whose free text holds one would match here and needs that text left out of the scan, not respelled.
 */
export const BARE_CLOCK = /(?<![\d:])\d{1,2}:\d{2}(?![\d:])(?!\s?[ap]\.m\.)/;

export function plainLanguageViolations(text: string): { rule: string; match: string }[] {
  const out: { rule: string; match: string }[] = [];
  for (const { rule, pattern } of PLAIN_RULES) {
    const m = pattern.exec(text);
    if (m) out.push({ rule, match: m[0] });
  }
  return out;
}
