import type { Page } from "@playwright/test";

/**
 * Elements whose text is cut on purpose, each with the reason a person still gets the full words. Anything else that
 * clips text is a defect: the gate lists it. Matched with `closest`, so a rule covers the element and everything inside it.
 */
export const CLIP_ALLOWED: { selector: string; reason: string }[] = [
  { selector: "ul[aria-hidden='true'] > li[data-anchor]", reason: "the scrubber's mark labels: decoration, ellipsised to avoid overlap; every state change is also in the Board's own event list and status line" },
  { selector: "[data-roster-state][title]", reason: "the roster block is drawn to its hours, so at a big font it cannot hold its glyph and name; the name is the block's title and the strip's accessible name, and the state word beside it is not cut" },
  { selector: "[class*='_wipe_']", reason: "the hold control's second, aria-hidden copy of its label: the fill's window clips it on purpose and reveals it as the fill grows; the first copy is the accessible name" },
];

/**
 * Everything on the page that hides content sideways, looking at every element (aria-hidden ones too: sighted people see
 * them) and every text node:
 *  - an element whose own overflow is not visible and whose content is wider than its box, and
 *  - a text node that sits partly outside an ancestor that clips it.
 * `.sr-only` text is skipped: it is clipped on purpose and is not drawn. So is any element hidden the same way by its own
 * CSS at this width (absolute, a 1 px box, `clip-path: inset(50%)`), e.g. the comparison table's column heads on a
 * phone, where every cell shows its column name instead: the check reads the computed style, so at a width where the
 * heads are drawn they are checked like anything else.
 */
export async function clippedContent(page: Page, allowed = CLIP_ALLOWED): Promise<string[]> {
  return page.evaluate((allow) => {
    const out: string[] = [];
    const label = (el: Element) => `${el.tagName.toLowerCase()}.${String((el as HTMLElement).className).slice(0, 28)}`;
    const visuallyHidden = (el: Element) => {
      for (let a: Element | null = el; a && a !== document.body; a = a.parentElement) {
        const cs = getComputedStyle(a);
        const r = a.getBoundingClientRect();
        if (cs.position === "absolute" && r.width <= 1 && r.height <= 1 && cs.clipPath.startsWith("inset(50%")) return true;
      }
      return false;
    };
    const skip = (el: Element) => el.closest(".sr-only") !== null || allow.some((a) => el.closest(a.selector) !== null) || visuallyHidden(el);
    const clips = (el: Element) => {
      const cs = getComputedStyle(el);
      return cs.overflowX !== "visible";
    };
    for (const el of document.querySelectorAll("body *")) {
      if (el.closest("svg") || skip(el) || !el.textContent?.trim()) continue;
      const cs = getComputedStyle(el);
      if (cs.display === "none" || cs.visibility === "hidden") continue;
      if (clips(el) && el.scrollWidth > el.clientWidth + 1) out.push(`box ${label(el)} "${el.textContent.trim().slice(0, 30)}" ${el.scrollWidth}>${el.clientWidth}`);
    }
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const text = n.textContent?.trim();
      const parent = n.parentElement;
      if (!text || !parent || parent.closest("svg") || skip(parent)) continue;
      const pcs = getComputedStyle(parent);
      if (pcs.display === "none" || pcs.visibility === "hidden" || Number(pcs.opacity) === 0) continue;
      const range = document.createRange();
      range.selectNodeContents(n);
      const r = range.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) continue;
      for (let a: Element | null = parent; a && a !== document.body; a = a.parentElement) {
        if (!clips(a)) continue;
        const ar = a.getBoundingClientRect();
        if (r.right > ar.right + 1 || r.left < ar.left - 1) {
          out.push(`text ${label(parent)} "${text.slice(0, 30)}" outside ${label(a)} (${Math.round(r.right)} > ${Math.round(ar.right)})`);
          break;
        }
      }
    }
    return [...new Set(out)];
  }, allowed);
}
