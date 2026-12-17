import { useEffect } from "react";

/** Sets the tab title after render (an effect, so the server's markup and hydration are untouched). */
export function useDocumentTitle(title: string): void {
  useEffect(() => { document.title = title; }, [title]);
}

export const LANDING_TITLE = "Covered: call in sick, go back to bed";
