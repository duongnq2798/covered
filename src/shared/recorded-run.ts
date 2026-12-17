import type { CampaignEvent } from "./events.js";

/** One campaign's events, saved for the landing hero and replays that need no server. */
export interface RecordedRun {
  format: 1;
  /** "sim": scripted personas and a fake dialer, no phones. "live": real calls (recorded by a later plan). */
  source: "sim" | "live";
  /** Shown wherever the run is shown. */
  label: string;
  /** How to regenerate the file. */
  recordedWith: string;
  tz: string;
  campaignId: string;
  events: CampaignEvent[];
}

export const DEMO_RUN_ID = "cmp_demo_run";

const UUID_ID = /^([a-z]+)_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * Makes a recorded run stable across regenerations: `cmp_<uuid>` becomes `campaignId`, every other `<kind>_<uuid>`
 * becomes `<kind>_1`, `<kind>_2`… in order of first appearance, and event ids are renumbered from 1 in id order.
 * Nothing else changes (ruling W7).
 */
export function normalizeRunIds(events: readonly CampaignEvent[], campaignId: string = DEMO_RUN_ID): CampaignEvent[] {
  const names = new Map<string, string>();
  const counts = new Map<string, number>();
  const rename = (value: string): string => {
    const m = UUID_ID.exec(value);
    if (!m) return value;
    if (m[1] === "cmp") return campaignId;
    let name = names.get(value);
    if (!name) {
      const n = (counts.get(m[1]!) ?? 0) + 1;
      counts.set(m[1]!, n);
      name = `${m[1]}_${n}`;
      names.set(value, name);
    }
    return name;
  };
  const walk = (x: unknown): unknown => {
    if (typeof x === "string") return rename(x);
    if (Array.isArray(x)) return x.map(walk);
    if (x && typeof x === "object") return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, walk(v)]));
    return x;
  };
  return [...events].sort((a, b) => a.id - b.id).map((e, i) => ({ ...(walk(e) as CampaignEvent), id: i + 1 }));
}
