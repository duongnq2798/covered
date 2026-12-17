import type { CampaignStatus } from "@shared/events";
import { Glyph } from "./glyph";
import { CAMPAIGN_STATUS } from "./state-words";
import s from "./status-chip.module.css";

export function StatusChip({ status }: { status: CampaignStatus }) {
  const look = CAMPAIGN_STATUS[status];
  return (
    <span className={s.chip} data-tone={look.tone} data-status={status}>
      <Glyph name={look.glyph} />
      {look.word}
    </span>
  );
}
