import { render } from "@testing-library/react";
import { useRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useFlip } from "../src/board/use-flip";
import { DURATION } from "../src/motion";

function List({ keys, active }: { keys: string[]; active: boolean }) {
  const ref = useRef<HTMLOListElement>(null);
  useFlip(ref, keys, active);
  return <ol ref={ref}>{keys.map((k, i) => <li key={k} data-key={k} data-top={i * 50}>{k}</li>)}</ol>;
}

describe("useFlip", () => {
  const animate = vi.fn();
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    return { top: Number(this.dataset.top ?? 0) } as DOMRect;
  });
  (HTMLElement.prototype as unknown as { animate: typeof animate }).animate = animate;
  afterEach(() => { animate.mockReset(); animate.mockImplementation(() => ({ cancel: vi.fn() })); vi.unstubAllGlobals(); });
  animate.mockImplementation(() => ({ cancel: vi.fn() }));

  it("slides a row from where it was to where it is, only while active", () => {
    const { rerender } = render(<List keys={["a", "b", "c"]} active={false} />);
    rerender(<List keys={["c", "a", "b"]} active={true} />);
    const moved = animate.mock.calls.map(([frames]) => frames[0].transform);
    expect(moved).toContain("translateY(100px)"); // c was at 100, now at 0
    expect(moved).toContain("translateY(-50px)"); // a was at 0, now at 50
    expect(animate.mock.calls.every(([frames, o]) => frames[1].transform === "none" && o.duration === DURATION.slow)).toBe(true);
  });

  it("never animates a reorder it was not told about (a reload, a snapshot)", () => {
    const { rerender } = render(<List keys={["a", "b"]} active={false} />);
    rerender(<List keys={["b", "a"]} active={false} />);
    expect(animate).not.toHaveBeenCalled();
  });

  it("does not slide a row that did not move, or one that has just appeared", () => {
    const { rerender } = render(<List keys={["a", "b"]} active={true} />);
    rerender(<List keys={["a", "b", "c"]} active={true} />);
    expect(animate).not.toHaveBeenCalled();
  });

  it("under reduced motion nothing slides", () => {
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: q.includes("reduce"), media: q }));
    const { rerender } = render(<List keys={["a", "b"]} active={false} />);
    rerender(<List keys={["b", "a"]} active={true} />);
    expect(animate).not.toHaveBeenCalled();
  });

  it("the live sequence: the order changes in one render, `active` turns true in the next (useSnap's layout effect)", () => {
    const { rerender } = render(<List keys={["a", "b", "c"]} active={false} />);
    rerender(<List keys={["c", "a", "b"]} active={false} />); // render N: the fill reorders, snapping is still false
    expect(animate).not.toHaveBeenCalled();
    rerender(<List keys={["c", "a", "b"]} active={true} />); // render N+1: useSnap has raised it
    const moved = animate.mock.calls.map(([frames]) => frames[0].transform);
    expect(moved).toContain("translateY(100px)");
    expect(moved).toContain("translateY(-50px)");
  });

  it("an old unconsumed reorder is not replayed by a later, unrelated activation", () => {
    const { rerender } = render(<List keys={["a", "b", "c"]} active={false} />);
    rerender(<List keys={["c", "a", "b"]} active={false} />);
    rerender(<List keys={["c", "a", "b"]} active={false} />);
    rerender(<List keys={["c", "a", "b"]} active={true} />);
    expect(animate).not.toHaveBeenCalled();
  });

  it("cancels what it started before measuring again and on unmount, so a rerun never stacks a slide", () => {
    const cancels: ReturnType<typeof vi.fn>[] = [];
    animate.mockImplementation(() => { const cancel = vi.fn(); cancels.push(cancel); return { cancel }; });
    const { rerender, unmount } = render(<List keys={["a", "b", "c"]} active={false} />);
    rerender(<List keys={["c", "a", "b"]} active={true} />);
    expect(cancels.length).toBe(3);
    rerender(<List keys={["c", "a", "b"]} active={false} />); // the 1200 ms snap-off rerun
    expect(cancels.every((c) => c.mock.calls.length === 1)).toBe(true);
    expect(animate).toHaveBeenCalledTimes(3);
    unmount();
  });

  it("composes with the CSS settle on the same element instead of replacing it", () => {
    const { rerender } = render(<List keys={["a", "b"]} active={false} />);
    rerender(<List keys={["b", "a"]} active={true} />);
    expect(animate.mock.calls[0]![1].composite).toBe("add");
  });
});
