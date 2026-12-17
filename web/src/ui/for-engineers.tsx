import type { ReactNode } from "react";
import { Glyph } from "./glyph";
import s from "./for-engineers.module.css";

/** The engineering proof, moved not removed (spec ruling 10): closed by default, one click away. */
export function ForEngineers({ children, label = "For engineers" }: { children: ReactNode; label?: string }) {
  return (
    <details className={s.box} data-engineers="">
      <summary><Glyph name="arrow" size={14} />{label}</summary>
      <div className={s.body}>{children}</div>
    </details>
  );
}
