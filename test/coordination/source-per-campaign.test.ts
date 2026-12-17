import { expect, it } from "vitest";
import { harness } from "./harness.js";

it("sourceFor decides each campaign's source (a judge run is sim even on a live server)", async () => {
  const h = harness({ coordinator: { source: "live", sourceFor: (sb: string) => (sb === "demo" ? "sim" : "live") } });
  const id = h.callout();
  await h.coord.start(id);
  expect(h.coord.board(id).source).toBe("sim");
});
