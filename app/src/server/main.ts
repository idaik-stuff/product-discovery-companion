import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { HOST, PORT, buildServer } from "./server.ts";

/** Per-user data folder outside the repository (ADR-0001). DC_DATA_DIR overrides it. */
function dataDir(): string {
  if (process.env.DC_DATA_DIR) return resolve(process.env.DC_DATA_DIR);
  const base = process.env.APPDATA ?? join(homedir(), ".local", "share");
  return join(base, "discovery-companion");
}

const here = fileURLToPath(new URL(".", import.meta.url));
const dbPath = join(dataDir(), "discovery.db");
const app = await buildServer({ dbPath, webRoot: resolve(here, "../../dist/web") });
await app.listen({ host: HOST, port: PORT });
app.log.info(`Discovery Companion: http://${HOST}:${PORT} (data: ${dbPath})`);
