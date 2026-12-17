import twilio from "twilio";
import WebSocket from "ws";
import { TOKEN } from "./twilio-driver.js";

/** `at` is performance.now(): monotonic real time, unaffected by a test that fakes Date. */
type Frame = { at: number; msg: Record<string, unknown> };

/** Twilio ConversationRelay's side of one call: a signed WebSocket upgrade, the setup frame, prompts and key presses. */
export class RelayClient {
  readonly frames: Frame[] = [];
  private constructor(private readonly ws: WebSocket) {
    ws.on("message", (d) => this.frames.push({ at: performance.now(), msg: JSON.parse(String(d)) as Record<string, unknown> }));
  }

  static async open(port: number, setup: { callSid: string; customParameters: Record<string, string> }): Promise<RelayClient> {
    const signature = twilio.getExpectedTwilioSignature(TOKEN, "wss://h.example/relay", {});
    const ws = new WebSocket(`ws://127.0.0.1:${port}/relay`, { headers: { "x-twilio-signature": signature } });
    await new Promise<void>((resolve, reject) => { ws.once("open", () => resolve()); ws.once("error", reject); });
    const c = new RelayClient(ws);
    ws.send(JSON.stringify({ type: "setup", sessionId: `VX${setup.callSid.slice(-8)}`, callSid: setup.callSid, customParameters: setup.customParameters }));
    return c;
  }

  say(text: string): void { this.ws.send(JSON.stringify({ type: "prompt", voicePrompt: text, last: true })); }
  press(digit: string): void { this.ws.send(JSON.stringify({ type: "dtmf", digit })); }
  hangUp(): void { this.ws.close(); }
  texts(): string { return this.frames.filter((f) => f.msg.type === "text").map((f) => String(f.msg.token)).join(""); }
  ended(): { at: number; reason: string } | null {
    const f = this.frames.find((x) => x.msg.type === "end");
    return f ? { at: f.at, reason: String((JSON.parse(String(f.msg.handoffData)) as { reason: string }).reason) } : null;
  }
  async waitFor(pred: () => boolean, ms = 4000): Promise<void> {
    const t0 = performance.now();
    while (!pred()) {
      if (performance.now() - t0 > ms) throw new Error(`relay condition not met within ${ms} ms; heard: ${this.texts()}`);
      await new Promise((r) => setTimeout(r, 10));
    }
  }
}
