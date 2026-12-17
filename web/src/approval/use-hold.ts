import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent } from "react";
import { DURATION } from "../motion";

/**
 * Spec §2.2: Enter confirms immediately, Space holds, assistive-technology clicks (detail 0) confirm,
 * a plain mouse click does nothing, and a pointer must stay down for the whole hold. The timer decides, not the animation.
 * Letting go early counts as `releasedEarly`; losing the pointer, blur, a context menu or a disabled control cancel without counting.
 */
export function useHold({ onConfirm, holdMs = DURATION.hold, disabled = false }: { onConfirm: () => void; holdMs?: number; disabled?: boolean }) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const confirm = useRef(onConfirm);
  confirm.current = onConfirm;
  const [holding, setHolding] = useState(false);
  const [releasedEarly, setReleasedEarly] = useState(0);
  /** 0, 1, 2: how far the hold has got, in thirds. It drives words, so progress shows even where nothing may move. */
  const [step, setStep] = useState<0 | 1 | 2>(0);
  const stepTimers = useRef<ReturnType<typeof setTimeout>[]>([]);

  const clearSteps = () => {
    for (const t of stepTimers.current) clearTimeout(t);
    stepTimers.current = [];
  };
  const start = () => {
    if (disabled || timer.current) return;
    setHolding(true);
    setStep(0);
    stepTimers.current = [setTimeout(() => setStep(1), holdMs / 3), setTimeout(() => setStep(2), (holdMs * 2) / 3)];
    timer.current = setTimeout(() => {
      timer.current = null;
      clearSteps();
      setHolding(false);
      confirm.current();
    }, holdMs);
  };
  const stop = (early: boolean) => {
    if (!timer.current) return;
    clearTimeout(timer.current);
    clearSteps();
    timer.current = null;
    setHolding(false);
    if (early) setReleasedEarly((n) => n + 1);
  };
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
    clearSteps();
  }, []);
  useEffect(() => { if (disabled) stop(false); }, [disabled]);

  const props = {
    onKeyDown(e: KeyboardEvent<HTMLButtonElement>) {
      if (e.key === "Enter") {
        e.preventDefault(); // no synthetic click afterwards
        if (disabled || e.repeat) return;
        stop(false); // a hold in progress is replaced by this confirmation, never added to it
        confirm.current();
      } else if (e.key === " ") {
        e.preventDefault();
        if (!e.repeat) start();
      }
    },
    onKeyUp(e: KeyboardEvent<HTMLButtonElement>) {
      if (e.key === " ") {
        e.preventDefault(); // Space would click on keyup
        stop(true);
      }
    },
    onPointerDown(e: PointerEvent<HTMLButtonElement>) {
      if (e.button === 0) start();
    },
    onPointerUp: () => stop(true),
    onPointerLeave: () => stop(true),
    onPointerCancel: () => stop(false),
    onLostPointerCapture: () => stop(false),
    onBlur: () => stop(false),
    onClick(e: MouseEvent<HTMLButtonElement>) {
      if (e.detail === 0 && !disabled) confirm.current();
    },
    onContextMenu(e: MouseEvent<HTMLButtonElement>) {
      e.preventDefault(); // a long press on touch screens is a hold, not a menu
      stop(false);
    },
  };
  return { holding, step, releasedEarly, props };
}
