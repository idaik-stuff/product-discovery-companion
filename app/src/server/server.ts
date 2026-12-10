import { IntentMdEngine } from "./engine/intent-md.ts";
import { C4Engine } from "./engine/c4-engine.ts";
import { existsSync } from "node:fs";
import { SpellingService } from "./engine/spelling-service.ts";
import type { Writable } from "node:stream";
import fastifyStatic from "@fastify/static";
import Fastify, { type FastifyInstance } from "fastify";
import { AssumptionsEngine } from "./engine/assumptions-engine.ts";
import { IdeationEngine } from "./engine/ideation-engine.ts";
import { MappingEngine } from "./engine/mapping-engine.ts";
import { TestingEngine } from "./engine/testing-engine.ts";
import { IntentEngine } from "./engine/intent-engine.ts";
import { MergeEngine } from "./engine/merge-engine.ts";
import { PrioritizationEngine } from "./engine/prioritization-engine.ts";
import { SessionEngine } from "./engine/session-engine.ts";
import { ClaudeCodeProvider } from "./providers/claude-code.ts";
import { ProviderRegistry } from "./providers/registry.ts";
import { SimulatedProvider } from "./providers/simulated.ts";
import type { GuideProvider } from "./providers/types.ts";
import { registerRoutes } from "./routes/api.ts";
import { SettingsService } from "./settings.ts";
import { openDb } from "./storage/db.ts";
import { Store } from "./storage/store.ts";

/** The server only ever listens on the local machine (plan: local-exposure). */
export const HOST = "127.0.0.1";
export const PORT = Number(process.env.DC_PORT ?? 4317);

export interface ServerOptions {
  dbPath: string;
  /** Built UI folder to serve, if present. */
  webRoot?: string;
  providers?: GuideProvider[];
  logStream?: Writable;
  logLevel?: string;
  timeoutMs?: number;
}

/**
 * Providers offered to the PM. Simulated is a developer and test tool, not shown unless
 * DC_SIMULATED=1 is set (owner decision, 2026-11-09).
 */
export function defaultProviders(env: NodeJS.ProcessEnv = process.env): GuideProvider[] {
  const providers: GuideProvider[] = [new ClaudeCodeProvider()];
  if (env.DC_SIMULATED === "1") providers.push(new SimulatedProvider());
  return providers;
}

export async function buildServer(options: ServerOptions): Promise<FastifyInstance> {
  const app = Fastify({
    logger: {
      level: options.logLevel ?? "info",
      ...(options.logStream ? { stream: options.logStream } : {}),
      // Request bodies are never logged; these paths are redacted in case they ever are (R7).
      redact: ["req.headers.authorization", "body.apiKey", "apiKey", "*.apiKey"],
    },
  });
  const store = new Store(openDb(options.dbPath));
  const registry = new ProviderRegistry(options.providers ?? defaultProviders());
  const settings = new SettingsService(store, registry);
  const engine = new SessionEngine(store, registry, settings, {
    ...(options.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}),
    onProviderCall: (call) => app.log.info({ providerCall: call }, "provider call"),
  });

  // CHG-022: spelling of everything else the team writes, checked in the background.
  const spelling = new SpellingService(store, registry, settings, {
    ...(options.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}),
    onProviderCall: (call) => app.log.info({ providerCall: call }, "provider call"),
  });

  app.addHook("onClose", async () => {
    await spelling.close();
    await engine.close();
    store.db.close();
  });
  // CHG-008a: closing sessions, the merge review and the product tree.
  const merge = new MergeEngine(store, registry, settings, {
    ...(options.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}),
    onProviderCall: (call) => app.log.info({ providerCall: call }, "provider call"),
  });
  const priorities = new PrioritizationEngine(store, merge);
  const ideation = new IdeationEngine(store, registry, settings, merge, priorities, {
    ...(options.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}),
    onProviderCall: (call) => app.log.info({ providerCall: call }, "provider call"),
  });
  const assumptions = new AssumptionsEngine(store, registry, settings, merge, ideation, {
    ...(options.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}),
    onProviderCall: (call) => app.log.info({ providerCall: call }, "provider call"),
  });
  const mapping = new MappingEngine(store, registry, settings, merge, ideation, {
    ...(options.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}),
    onProviderCall: (call) => app.log.info({ providerCall: call }, "provider call"),
  });
  const testing = new TestingEngine(store, registry, settings, ideation, {
    ...(options.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}),
    onProviderCall: (call) => app.log.info({ providerCall: call }, "provider call"),
  });
  // CHG-043: C4, the assumptions and experiments for the three options.
  const c4 = new C4Engine(store, registry, settings, ideation, assumptions, mapping, testing, {
    ...(options.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}),
    onProviderCall: (call) => app.log.info({ providerCall: call }, "provider call"),
  });
  const intent = new IntentEngine(store, registry, settings, merge, priorities, testing, {
    ...(options.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}),
    onProviderCall: (call) => app.log.info({ providerCall: call }, "provider call"),
  });
  // CHG-046: C5, the intent.md.
  const intentMd = new IntentMdEngine(store, registry, settings, merge, priorities, ideation, testing, {
    ...(options.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}),
    onProviderCall: (call) => app.log.info({ providerCall: call }, "provider call"),
  });
  await registerRoutes(app, { store, engine, settings, merge, priorities, ideation, assumptions, mapping, testing, intent, spelling, c4, intentMd });

  if (options.webRoot && existsSync(options.webRoot)) {
    await app.register(fastifyStatic, { root: options.webRoot });
    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith("/api/")) return reply.code(404).send({ error: "Not found" });
      return reply.sendFile("index.html");
    });
  }
  return app;
}
