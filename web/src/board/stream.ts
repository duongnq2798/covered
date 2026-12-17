import type { StreamSnapshot } from "@shared/api";
import { reduceBoard, type BoardState } from "@shared/board-reducer";
import type { CampaignEvent } from "@shared/events";
import type { RunSource } from "../ui/source-label";

export type StreamStatus = "connecting" | "live" | "reconnecting" | "missing" | "error" | "signed_out" | "forbidden";

export interface StreamView {
  status: StreamStatus;
  board: BoardState | null;
  /** serverNow − device clock at the snapshot: every timer on the Board adds this (Review Focus 5). */
  clockOffsetMs: number;
  canApprove: boolean;
  /** What the data is, from the snapshot (engine-provided, never assumed); null until the first snapshot. */
  source: RunSource | null;
  /** The last event that arrived as a live delta (the Snap plays only for these). */
  lastLive: CampaignEvent | null;
  /**
   * The id of a shift.filled that arrived as a live delta. It outlives the events that follow it (the engine writes
   * callout.update and followup.planned with the booking) and is cleared by the next snapshot, so the Snap's trigger
   * does not depend on how the deltas were batched into renders.
   */
  liveFillId: number | null;
}

export type StreamMessage = { kind: "snapshot"; snapshot: StreamSnapshot } | { kind: "delta"; event: CampaignEvent };

export const INITIAL_VIEW: StreamView = { status: "connecting", board: null, clockOffsetMs: 0, canApprove: false, source: null, lastLive: null, liveFillId: null };

const isObject = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);

/** The stream is outside input: anything that is not the documented shape is dropped. */
export function parseStreamMessage(type: string, data: string): StreamMessage | null {
  let value: unknown;
  try {
    value = JSON.parse(data);
  } catch {
    return null;
  }
  if (!isObject(value)) return null;
  // A serverNow that is not a time would turn every timer on the Board into NaN, so it is refused here.
  if (type === "snapshot" && isObject(value.board) && typeof value.serverNow === "string" && Number.isFinite(Date.parse(value.serverNow)) && typeof value.canApprove === "boolean" && (value.source === "sim" || value.source === "live")) {
    return { kind: "snapshot", snapshot: value as unknown as StreamSnapshot };
  }
  if (type === "delta" && Number.isInteger(value.id) && typeof value.type === "string" && typeof value.at === "string") {
    return { kind: "delta", event: value as unknown as CampaignEvent };
  }
  return null;
}

/**
 * A snapshot replaces everything. A delta is folded only when its id is above the Board's: that never repeats an event and
 * never folds out of order. A delta that skips ahead is still applied: event ids are store-wide, so another campaign's
 * events leave holes in this campaign's ids and `id > last + 1` is not a gap. The server delivers a campaign's events in
 * id order from its own table and resumes (or re-sends a snapshot) on reconnect, so a missed event cannot hide behind a hole.
 */
export function applyStreamMessage(v: StreamView, msg: StreamMessage, receivedAtMs: number): StreamView {
  if (msg.kind === "snapshot") {
    return {
      status: "live",
      board: msg.snapshot.board,
      clockOffsetMs: Date.parse(msg.snapshot.serverNow) - receivedAtMs,
      canApprove: msg.snapshot.canApprove,
      source: msg.snapshot.source,
      lastLive: null,
      liveFillId: null,
    };
  }
  if (!v.board) return v;
  if (msg.event.id <= v.board.lastEventId) return v.status === "live" ? v : { ...v, status: "live" };
  return {
    ...v, status: "live", board: reduceBoard(v.board, msg.event), lastLive: msg.event,
    liveFillId: msg.event.type === "shift.filled" ? msg.event.id : v.liveFillId,
  };
}
