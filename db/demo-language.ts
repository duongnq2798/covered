import type { Db } from "../src/domain/db.js";

/**
 * Sets the demo caller Lan's saved language (DEMO_CALLER_LANGUAGE), on every boot and reseed like the demo phones:
 * vi-VN makes her call-out and callback calls Vietnamese; unset puts the seed's en-US back.
 */
export function applyDemoCallerLanguage(db: Db, o: { sandboxId: string; language: "en-US" | "vi-VN" | undefined }): void {
  db.prepare("UPDATE caregivers SET preferred_language = ? WHERE id = 'cg_lan' AND sandbox_id = ?").run(o.language ?? "en-US", o.sandboxId);
}
