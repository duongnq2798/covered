import type { RelaySocket } from "../relay/session.js";

/**
 * ConversationRelay's frames without a network (Try it, spec §3.2): the server feeds it setup and prompt frames; what the
 * session sends back is read only for `end`. Covered's words reach the browser as attempt.turn events, not through here.
 */
export class TextSocket implements RelaySocket {
  private onMessage: ((data: unknown) => void) | null = null;
  private onClose: (() => void) | null = null;
  private done = false;

  constructor(private readonly o: { onEnd: () => void }) {}

  get closed(): boolean { return this.done; }

  on(event: "message", cb: (data: unknown) => void): void;
  on(event: "close", cb: () => void): void;
  on(event: "message" | "close", cb: ((data: unknown) => void) | (() => void)): void {
    if (event === "message") this.onMessage = cb as (data: unknown) => void;
    else this.onClose = cb as () => void;
  }

  /** A frame as ConversationRelay would send it (setup, prompt). */
  receive(frame: object): void {
    if (!this.done) this.onMessage?.(JSON.stringify(frame));
  }

  send(data: string): void {
    if (this.done) return;
    let type: unknown;
    try {
      type = (JSON.parse(data) as { type?: unknown }).type;
    } catch { return; } // not a frame: nothing to do
    if (type === "end") this.close();
  }

  /** Like the caller putting the phone down: the session closes, then the leg is hung up. Idempotent. */
  close(_code?: number): void {
    if (this.done) return;
    this.done = true;
    this.onClose?.();
    this.o.onEnd();
  }
}
