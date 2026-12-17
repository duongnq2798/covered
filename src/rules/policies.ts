import type { ApprovalMode, Rule, WavePolicy } from "./catalog.js";

export interface Policies {
  approval: ApprovalMode;
  wave: WavePolicy;
  family: { enabled: boolean; contactId: string | null };
}

export const DEFAULT_POLICIES: Policies = {
  approval: { mode: "auto", timeoutMinutes: 10, onTimeout: "keep_waiting" },
  wave: { waveSize: 3, maxWaves: 2, ringTimeoutSeconds: 25, escalateAfterMinutes: 8, urgencyScaling: true },
  family: { enabled: false, contactId: null },
};

/** Campaign-level policies for one client. A client's family_notification rule overrides the agency's. */
export function resolvePolicies(rules: Rule[], clientId: string): Policies {
  const p: Policies = structuredClone(DEFAULT_POLICIES);
  let clientFamily: Policies["family"] | null = null;
  for (const r of rules) {
    if (r.type === "approval_mode" && r.scope === "agency") p.approval = { ...r.params };
    if (r.type === "wave_policy" && r.scope === "agency") p.wave = { ...r.params };
    if (r.type === "family_notification") {
      if (r.scope === "agency") p.family = { ...r.params };
      if (r.scope === "client" && r.subjectId === clientId) clientFamily = { ...r.params };
    }
  }
  if (clientFamily) p.family = clientFamily;
  return p;
}

/**
 * When the scheduler takes over. With urgency scaling the window shrinks as the shift nears:
 * min(escalateAfter, max(2 min, minutesToStart / 6)) — fixed at campaign creation (ruling R8).
 */
export function escalationDeadline(wave: WavePolicy, openedAt: Date, shiftStart: Date): Date {
  let minutes = wave.escalateAfterMinutes;
  if (wave.urgencyScaling) {
    const toStart = (shiftStart.getTime() - openedAt.getTime()) / 60_000;
    minutes = Math.min(minutes, Math.max(2, toStart / 6));
  }
  return new Date(openedAt.getTime() + Math.round(minutes * 60_000));
}
