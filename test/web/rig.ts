import { seedSandbox } from "../../db/seed.js";
import { loadConfig } from "../../src/config.js";
import { EventStore } from "../../src/coordination/events.js";
import { openDb, type Db } from "../../src/domain/db.js";
import { Repo } from "../../src/domain/repo.js";
import { FakeLlm } from "../../src/llm/fake.js";
import { createLogger } from "../../src/observability/log.js";
import { buildServer } from "../../src/server.js";
import type { CampaignEvent, NewEvent } from "../../src/shared/events.js";

type ServerDeps = Parameters<typeof buildServer>[0];

/**
 * A seeded database, one EventStore and a server over them. `extra` passes the web deps later tasks add;
 * `depsFor` builds deps over the rig's own database (staff sign-in needs the same db).
 */
export async function rig(extra: Partial<Omit<ServerDeps, "config" | "repo" | "llm" | "log">> & { withEvents?: boolean; depsFor?: (db: Db) => Partial<ServerDeps> } = {}) {
  const db = openDb(":memory:");
  seedSandbox(db, { sandboxId: "demo", now: new Date("2026-12-10T10:00:00Z") });
  const repo = new Repo(db);
  const events = new EventStore(db);
  const { withEvents = true, depsFor, ...deps } = extra;
  const app = await buildServer({
    config: loadConfig({}), repo, llm: new FakeLlm([]), log: createLogger("silent"),
    ...(withEvents ? { events } : {}), ...deps, ...(depsFor ? depsFor(db) : {}),
  });
  return { db, repo, events, app };
}

/** Stores a story's events (engine fixture test/shared/story.ts) through the real EventStore; returns them with their new ids. */
export function addStory(events: EventStore, list: readonly CampaignEvent[]): CampaignEvent[] {
  return list.map(({ id: _id, ...rest }) => events.append(rest as NewEvent));
}
