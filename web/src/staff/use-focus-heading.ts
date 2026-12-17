import { useEffect, useRef } from "react";

/**
 * A screen that swaps its own body after a person's action (signed in, link used up, no passkeys here) is not a navigation, so
 * nothing moves focus: the pressed button unmounts and focus falls to the page top. This moves it to the new h1 when `screen`
 * changes after `arm()` was called (never on first load, never when the screen stays the same).
 */
export function useFocusHeadingOnChange(screen: string): () => void {
  const armed = useRef(false);
  const last = useRef(screen);
  useEffect(() => {
    if (last.current === screen) return;
    last.current = screen;
    if (!armed.current) return;
    const h1 = document.querySelector<HTMLElement>("main h1");
    if (!h1) return;
    h1.tabIndex = -1;
    h1.focus({ preventScroll: true });
  }, [screen]);
  return () => { armed.current = true; };
}
