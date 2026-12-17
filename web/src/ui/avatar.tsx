import { initialOf } from "../words/vocabulary";
import type { Tone } from "./state-words";
import s from "./avatar.module.css";

/** An initial in a circle (ruling B11). Hidden from assistive technology: the name is always written beside it. */
export function Avatar({ name, tone = "quiet", size = "md" }: { name: string; tone?: Tone; size?: "sm" | "md" | "lg" }) {
  return <span className={s.avatar} data-avatar="" data-tone={tone} data-size={size} aria-hidden="true">{initialOf(name)}</span>;
}
