import { useRef, useState } from "react";
import { demoEmbedUrl } from "../site";
import s from "./demo-video.module.css";
import { Glyph } from "./glyph";
import { PillButton } from "./pill";

/**
 * "Watch the demo": a button that opens the video in a modal dialog. The YouTube player is created on open and removed on
 * close, so nothing is fetched from YouTube until someone asks for it, and closing stops the sound. Esc, the close button
 * and a click on the backdrop all close it; focus returns to the button (native <dialog>).
 *
 * `look="link"` is the site header's quiet form (owner, 2026-12-17: "nút watch demo lên header"): a play ring and a word,
 * the word hidden on a phone, where the ring alone stays a 44 px target named by its label.
 */
export function DemoVideo({ label = "Watch the demo", videoId, look = "pill" }: { label?: string; videoId?: string | null; look?: "pill" | "link" }) {
  const src = demoEmbedUrl(videoId);
  const ref = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  if (src === null) return null;
  const close = () => ref.current?.close();
  const openIt = () => { setOpen(true); ref.current?.showModal?.(); };
  return (
    <>
      {look === "link" ? (
        <button type="button" className={s.link} aria-haspopup="dialog" onClick={openIt}>
          <span className={s.ring} aria-hidden="true"><Glyph name="play" size={12} /></span>
          <span className={s.word}>{label}</span>
        </button>
      ) : (
        <PillButton variant="secondary" glyph="play" aria-haspopup="dialog" onClick={openIt}>{label}</PillButton>
      )}
      <dialog ref={ref} className={s.dialog} aria-label="Covered demo video" onClose={() => setOpen(false)}
        onClick={(e) => { if (e.target === e.currentTarget) close(); }}>
        <div className={s.box}>
          <div className={s.bar}>
            <p className={s.title}>Covered: the demo</p>
            <button type="button" className={s.close} onClick={close}>Close</button>
          </div>
          <div className={s.frame}>
            {open
              ? <iframe src={src} title="Covered demo video" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" />
              : null}
          </div>
        </div>
      </dialog>
    </>
  );
}
