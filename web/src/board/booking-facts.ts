import type { Lane, Receipt } from "@shared/board-reducer";
import type { CampaignStatus } from "@shared/events";

/**
 * What the board says about the booking. Callers pass `{ status: board.status, receipt: board.receipt }` (Task 11 and
 * Task 15: pass it for every lane, never a boolean). Omitted means no booking is known, so nothing is claimed.
 */
export interface Booking { status: CampaignStatus; receipt: Receipt | null }

/** laneBooked: this very lane holds the receipt (drives "Booked"). shiftTaken: someone holds it (drives "shift taken"). */
export function bookingFacts(lane: Lane, booking?: Booking): { laneBooked: boolean; shiftTaken: boolean } {
  const shiftTaken = booking?.status === "FILLED" && !!booking.receipt;
  return { shiftTaken, laneBooked: shiftTaken && booking?.receipt?.attemptId === lane.attemptId };
}
