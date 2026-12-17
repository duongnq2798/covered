import { expect, test } from "@playwright/test";
import { gatePages } from "./pages";
import { ready } from "./world";

const SPARK = "rgb(242, 107, 29)"; // --spark: decoration, or --on-spark text only (white on it is 3.05:1)
const ON_SPARK = "rgb(15, 27, 45)"; // --on-spark

test("no text sits on --spark unless it is ink, and no night surface is left (spec §3.0, ruling B17)", async ({ page, request }) => {
  for (const p of await gatePages(request)) {
    await page.goto(p.path);
    if (p.heading) await expect(page.getByRole("heading", { level: 1, name: p.heading })).toBeVisible();
    else await ready(page, p.path);
    const found = await page.evaluate(([spark, ink]) => {
      const bad: string[] = [];
      /** The colour a text node is painted on: the nearest ancestor with a background that is not transparent. */
      const groundOf = (el: Element | null): string => {
        for (let e = el; e; e = e.parentElement) {
          const c = getComputedStyle(e).backgroundColor;
          if (c !== "rgba(0, 0, 0, 0)" && c !== "transparent") return c;
        }
        return "rgb(255, 255, 255)";
      };
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const text = n.textContent?.trim();
        if (!text) continue;
        const el = n.parentElement!;
        const cs = getComputedStyle(el);
        if (cs.visibility === "hidden" || cs.display === "none") continue;
        if (groundOf(el) === spark && cs.color !== ink) bad.push(`${el.tagName.toLowerCase()} "${text.slice(0, 40)}" is ${cs.color} on --spark`);
      }
      if (document.querySelector(".night, [data-sky]")) bad.push("a night surface (.night or [data-sky]) is still in the page");
      return bad;
    }, [SPARK, ON_SPARK] as const);
    expect(found, p.name).toEqual([]);
  }
});
