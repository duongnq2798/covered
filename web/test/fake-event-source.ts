import type { EventSourceLike, StreamDeps } from "../src/board/use-campaign-stream";

/** Stands in for the browser's EventSource: tests decide what the server says, so nothing touches the network. */
export class FakeEventSource implements EventSourceLike {
  static instances: FakeEventSource[] = [];
  readyState = 0;
  /** What a real EventSource would send as Last-Event-ID on its next reconnect: the id of the last message. */
  lastEventId = "";
  private connected = false;
  onerror: ((e: Event) => void) | null = null;
  onopen: ((e: Event) => void) | null = null;
  private listeners = new Map<string, ((e: MessageEvent) => void)[]>();

  constructor(public url: string) {
    FakeEventSource.instances.push(this);
  }

  addEventListener(type: string, fn: (e: MessageEvent) => void): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), fn]);
  }

  close(): void {
    this.readyState = 2;
  }

  /** A message from the server. Like the browser: `open` fires before the first message of a connection, and a closed source hears nothing. */
  emit(type: string, data: unknown): void {
    if (this.readyState === 2) return;
    if (!this.connected) this.open();
    const text = typeof data === "string" ? data : JSON.stringify(data);
    // The server sends `id: <n>` with every snapshot (board.lastEventId) and delta (event.id).
    try {
      const v = JSON.parse(text) as { id?: unknown; board?: { lastEventId?: unknown } };
      const id = type === "snapshot" ? v?.board?.lastEventId : v?.id;
      if (typeof id === "number") this.lastEventId = String(id);
    } catch {
      /* hostile data carries no id */
    }
    const e = new MessageEvent(type, { data: text, lastEventId: this.lastEventId });
    for (const fn of this.listeners.get(type) ?? []) fn(e);
  }

  /** Several messages delivered in one task (one network read), before React can render in between. */
  emitBatch(messages: readonly (readonly [type: string, data: unknown])[]): void {
    for (const [type, data] of messages) this.emit(type, data);
  }

  /** The browser (re)connected: it fires `open` on the first connection and on every automatic reconnect. */
  open(): void {
    if (this.readyState === 2) return;
    this.readyState = 1;
    this.connected = true;
    this.onopen?.(new Event("open"));
  }

  /** readyState 0 = the browser is retrying; 2 = it gave up (non-200 answer). */
  fail(readyState: 0 | 2): void {
    this.readyState = readyState;
    this.connected = false;
    this.onerror?.(new Event("error"));
  }

  static latest(): FakeEventSource {
    return FakeEventSource.instances.at(-1)!;
  }
}

export function fakeDeps(fetchStatus = 200): StreamDeps & { fetched: string[] } {
  const fetched: string[] = [];
  return {
    fetched,
    EventSource: FakeEventSource,
    fetch: (async (url: string) => {
      fetched.push(url);
      return new Response("{}", { status: fetchStatus });
    }) as typeof fetch,
  };
}
