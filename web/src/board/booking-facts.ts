import { bookedOn, coveredBy, type Lane, type Receipt } from "@shared/board-reducer";
import type { CampaignStatus } from "@shared/events";
import { cleanUntrusted } from "../ui/untrusted-text";

/**
 * What the board says about the booking. Callers pass `{ status: board.status, receipt: board.receipt }` (Task 11 and
 * Task 15: pass it for every lane, never a boolean). Omitted means no booking is known, so nothing is claimed.
 */
export interface Booking { status: CampaignStatus; receipt: Receipt | null }

/** laneBooked: this very lane's person is on the receipt, for the shift or their part of it (drives "Booked"). shiftTaken: someone holds it (drives "shift taken"). */
export function bookingFacts(lane: Lane, booking?: Booking): { laneBooked: boolean; shiftTaken: boolean } {
  const shiftTaken = booking?.status === "FILLED" && !!booking.receipt;
  return { shiftTaken, laneBooked: shiftTaken && bookedOn(booking?.receipt ?? null, lane.attemptId) };
}

/** Who is on the receipt, in words: "Minh", or "Rosa and Minh" when they share the shift. Each name is cleaned and cut on its own. */
export function bookedNames(r: Receipt): string {
  const clean = (name: string) => cleanUntrusted(name, 40);
  return coveredBy({ firstName: clean(r.firstName), parts: r.parts?.map((p) => ({ ...p, firstName: clean(p.firstName) })) });
}
