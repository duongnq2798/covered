/** Hours of a shift, ISO times. */
export interface Hours { startAt: string; endAt: string }

const ms = (iso: string) => Date.parse(iso);

/**
 * Can this part offer and one other cover the whole shift? `covers`: yes, and `mine` is what is left for this person: the
 * other already hung up on the hours they offered, so theirs stay as they were. `gap`: no, but it would with the hours in
 * `needed` (the smallest change over all the others). Null: no other offer reaches either end of the shift.
 */
export function splitWith<T extends Hours>(shift: Hours, offer: Hours, others: readonly T[]): { kind: "covers"; other: T; mine: Hours } | { kind: "gap"; needed: Hours } | null {
  let gap: { needed: Hours; change: number } | null = null;
  for (const other of others) {
    const head = ms(other.startAt) === ms(shift.startAt);
    const tail = ms(other.endAt) === ms(shift.endAt);
    if (head === tail) continue; // reaches neither end (or is the whole shift, which is never a part)
    const needed: Hours = head ? { startAt: other.endAt, endAt: shift.endAt } : { startAt: shift.startAt, endAt: other.startAt };
    if (ms(offer.startAt) <= ms(needed.startAt) && ms(offer.endAt) >= ms(needed.endAt)) return { kind: "covers", other, mine: needed };
    const change = Math.max(0, ms(offer.startAt) - ms(needed.startAt)) + Math.max(0, ms(needed.endAt) - ms(offer.endAt));
    if (!gap || change < gap.change) gap = { needed, change };
  }
  return gap ? { kind: "gap", needed: gap.needed } : null;
}
