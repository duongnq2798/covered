import { fireEvent, render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { CrossfadeWord } from "../src/ui/crossfade-word";

describe("CrossfadeWord", () => {
  it("first render shows one word with no animation state; a change keeps the old word only as a hidden leaving layer", () => {
    const { container, rerender } = render(<CrossfadeWord word="Ringing…" glyph="ring" tone="live" />);
    expect(container.querySelectorAll("[data-state]")).toHaveLength(1);
    expect(container.querySelector("[data-state='first']")!.textContent).toBe("Ringing…");
    rerender(<CrossfadeWord word="Talking…" glyph="talk" tone="live" />);
    expect(container.querySelector("[data-state='changed']")!.textContent).toBe("Talking…");
    const leaving = container.querySelector("[data-state='leaving']")!;
    expect(leaving.textContent).toBe("Ringing…");
    expect(leaving.getAttribute("aria-hidden")).toBe("true");
  });
  it("drops the leaving layer when its fade ends", () => {
    const { container, rerender } = render(<CrossfadeWord word="A" glyph="dot" tone="quiet" />);
    rerender(<CrossfadeWord word="B" glyph="dot" tone="quiet" />);
    // fireEvent runs inside act, so React flushes the state update the event schedules.
    fireEvent.animationEnd(container.querySelector("[data-state='leaving']")!);
    expect(container.querySelector("[data-state='leaving']")).toBeNull();
  });
  it("sizes itself once to the widest word it will ever show: hidden copies, no state, nothing read aloud", () => {
    const reserve = ["Ringing…", "Couldn't make it", "Ringing…"];
    const { container, rerender } = render(<CrossfadeWord word="Ringing…" glyph="ring" tone="live" reserve={reserve} />);
    const sizers = [...container.querySelectorAll("[data-sizer]")];
    expect(sizers.map((n) => n.textContent)).toEqual(["Ringing…", "Couldn't make it"]); // each word once
    for (const n of sizers) {
      expect(n.getAttribute("aria-hidden")).toBe("true");
      expect(n.hasAttribute("data-state")).toBe(false); // the motion gate sees only the shown word
    }
    expect(container.querySelectorAll("[data-state]")).toHaveLength(1);
    rerender(<CrossfadeWord word="Couldn't make it" glyph="declined" tone="quiet" reserve={reserve} />);
    expect(container.querySelectorAll("[data-sizer]")).toHaveLength(2);
  });
});
