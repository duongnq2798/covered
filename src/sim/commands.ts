export type SimCommand =
  | { kind: "say"; text: string }
  | { kind: "silence" }
  | { kind: "dtmf"; digit: string }
  | { kind: "state" }
  | { kind: "quit" }
  | { kind: "empty" };

export function parseSimCommand(line: string): SimCommand {
  const t = line.trim();
  if (!t) return { kind: "empty" };
  if (t === "/silence") return { kind: "silence" };
  if (t === "/state") return { kind: "state" };
  if (t === "/quit") return { kind: "quit" };
  const dtmf = /^\/dtmf\s+([0-9*#])$/.exec(t);
  if (dtmf?.[1]) return { kind: "dtmf", digit: dtmf[1] };
  return { kind: "say", text: t };
}
