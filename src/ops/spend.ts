import type { Config } from "../config.js";
import type { Repo } from "../domain/repo.js";
import type { Clock } from "../shared/clock.js";

export interface SpendPrices { twilioPerMinUsd: number; twilioInPerMinUsd: number; amdPerCallUsd: number; llmInPerMTokUsd: number; llmOutPerMTokUsd: number }
export type Admission = { ok: true } | { ok: false; reason: "daily_ceiling" | "campaign_cap" };

export function pricesFrom(c: Config): SpendPrices {
  return { twilioPerMinUsd: c.TWILIO_PRICE_PER_MIN_USD, twilioInPerMinUsd: c.TWILIO_INBOUND_PRICE_PER_MIN_USD, amdPerCallUsd: c.TWILIO_AMD_PRICE_USD, llmInPerMTokUsd: c.LLM_PRICE_IN_PER_MTOK, llmOutPerMTokUsd: c.LLM_PRICE_OUT_PER_MTOK };
}

/**
 * Estimates and records what real calls cost, per sandbox, day (UTC) and campaign, and refuses new waves past the daily
 * ceiling (global across sandboxes) or the per-campaign cap (spec §2.7). Calls already in flight always finish.
 * Estimates from config prices with a dated source, never invented (ruling 13); /status says "estimate".
 */
export class SpendGovernor {
  constructor(private readonly o: { repo: Repo; clock: Clock; prices: SpendPrices; dailyCeilingUsd: number; campaignCapUsd: number }) {}

  get ceilingUsd(): number { return this.o.dailyCeilingUsd; }

  private day(): string { return this.o.clock.now().toISOString().slice(0, 10); }

  today(): { day: string; twilioUsd: number; llmUsd: number; totalUsd: number; ceilingUsd: number } {
    const day = this.day();
    const s = this.o.repo.spendForDay(day);
    return { day, twilioUsd: s.twilioUsd, llmUsd: s.llmUsd, totalUsd: s.twilioUsd + s.llmUsd, ceilingUsd: this.o.dailyCeilingUsd };
  }

  /** A finished leg: voice is billed per started minute; AMD once per answered call. Returns the estimate in USD. */
  recordCall(i: { sandboxId: string; campaignId: string | null; durationSec: number; answered: boolean; inbound?: boolean }): number {
    const perMin = i.inbound ? this.o.prices.twilioInPerMinUsd : this.o.prices.twilioPerMinUsd;
    const usd = Math.ceil(Math.max(0, i.durationSec) / 60) * perMin + (i.answered ? this.o.prices.amdPerCallUsd : 0);
    if (usd > 0) this.o.repo.addSpend({ sandboxId: i.sandboxId, day: this.day(), twilioUsd: usd, llmUsd: 0, campaignId: i.campaignId });
    return usd;
  }

  recordLlm(i: { sandboxId: string; campaignId: string | null; inputTokens: number; outputTokens: number }): number {
    const usd = (i.inputTokens * this.o.prices.llmInPerMTokUsd + i.outputTokens * this.o.prices.llmOutPerMTokUsd) / 1_000_000;
    if (usd > 0) this.o.repo.addSpend({ sandboxId: i.sandboxId, day: this.day(), twilioUsd: 0, llmUsd: usd, campaignId: i.campaignId });
    return usd;
  }

  /** A new wave of `legs` calls, priced at one answered minute each, must fit under both limits. */
  admitWave(i: { campaignId: string; legs: number }): Admission {
    const next = i.legs * (this.o.prices.twilioPerMinUsd + this.o.prices.amdPerCallUsd);
    if (this.today().totalUsd + next > this.o.dailyCeilingUsd) return { ok: false, reason: "daily_ceiling" };
    if (this.o.repo.campaignSpend(i.campaignId) + next > this.o.campaignCapUsd) return { ok: false, reason: "campaign_cap" };
    return { ok: true };
  }
}
