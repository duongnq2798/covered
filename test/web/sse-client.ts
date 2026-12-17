export interface SseMessage { event: string; id: string | null; data: string }

/** Reads a text/event-stream over real HTTP (app.inject cannot stream). Comments are kept in raw() only. */
export async function openStream(url: string, headers: Record<string, string> = {}) {
  const ctrl = new AbortController();
  const res = await fetch(url, { headers: { accept: "text/event-stream", ...headers }, signal: ctrl.signal });
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let all = "";
  const queue: SseMessage[] = [];
  // One read stays in flight until a consumer takes its value: a read that settles after its race timed out is kept for the next call.
  let inflight: Promise<ReadableStreamReadResult<Uint8Array>> | null = null;
  const TIMEOUT = Symbol("timeout");
  async function pull(ms: number): Promise<ReadableStreamReadResult<Uint8Array> | typeof TIMEOUT> {
    inflight ??= reader.read();
    const timer = new Promise<typeof TIMEOUT>((r) => setTimeout(() => r(TIMEOUT), Math.max(1, ms)));
    const got = await Promise.race([inflight, timer]);
    if (got !== TIMEOUT) inflight = null;
    return got;
  }
  function take(chunk: ReadableStreamReadResult<Uint8Array> | typeof TIMEOUT): boolean {
    if (chunk === TIMEOUT || !chunk.value) return false;
    const text = decoder.decode(chunk.value, { stream: true }); buffer += text; all += text; drain();
    return true;
  }

  function drain() {
    let cut: number;
    while ((cut = buffer.indexOf("\n\n")) >= 0) {
      const frame = buffer.slice(0, cut);
      buffer = buffer.slice(cut + 2);
      const msg: SseMessage = { event: "message", id: null, data: "" };
      let hasData = false;
      for (const line of frame.split("\n")) {
        if (line.startsWith(":") || line === "") continue;
        const [field, ...rest] = line.split(":");
        const value = rest.join(":").replace(/^ /, "");
        if (field === "event") msg.event = value;
        else if (field === "id") msg.id = value;
        else if (field === "data") { msg.data += (hasData ? "\n" : "") + value; hasData = true; }
      }
      if (hasData) queue.push(msg);
    }
  }

  return {
    status: res.status,
    headers: res.headers,
    /** Waits until `count` more messages have arrived (or fails after timeoutMs). */
    async next(count: number, timeoutMs = 2000): Promise<SseMessage[]> {
      const deadline = Date.now() + timeoutMs;
      while (queue.length < count) {
        if (Date.now() > deadline) throw new Error(`timed out waiting for ${count} messages; have ${queue.length}: ${all}`);
        const chunk = await pull(deadline - Date.now());
        if (chunk !== TIMEOUT && chunk.done) await new Promise((r) => setTimeout(r, 5)); // stream ended: wait out the deadline
        else take(chunk);
      }
      return queue.splice(0, count);
    },
    /** Everything received so far, comments included. */
    raw: () => all,
    async readFor(ms: number): Promise<void> {
      const until = Date.now() + ms;
      while (Date.now() < until) {
        const chunk = await pull(until - Date.now());
        if (chunk !== TIMEOUT && chunk.done) { await new Promise((r) => setTimeout(r, Math.max(1, until - Date.now()))); break; }
        take(chunk);
      }
    },
    /** Reads until `pred(raw())` holds (condition-based: robust to a starved event loop); fails after deadlineMs. */
    async readUntil(pred: (raw: string) => boolean, deadlineMs = 2000, what = "condition"): Promise<void> {
      const deadline = Date.now() + deadlineMs;
      while (!pred(all)) {
        if (Date.now() > deadline) throw new Error(`timed out after ${deadlineMs} ms waiting for ${what}; received: ${all.slice(-300)}`);
        const chunk = await pull(deadline - Date.now());
        if (chunk !== TIMEOUT && chunk.done) throw new Error(`stream ended while waiting for ${what}`);
        take(chunk);
      }
    },
    /** Reads until the server ends the stream; fails after deadlineMs. */
    async readToEnd(deadlineMs = 2000): Promise<void> {
      const deadline = Date.now() + deadlineMs;
      for (;;) {
        if (Date.now() > deadline) throw new Error(`stream still open after ${deadlineMs} ms; received: ${all.slice(-300)}`);
        let chunk;
        try { chunk = await pull(deadline - Date.now()); } catch { return; } // a reset also ends it
        if (chunk !== TIMEOUT && chunk.done) return;
        take(chunk);
      }
    },
    pending: () => queue.length,
    close: () => ctrl.abort(),
  };
}
