import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { win32 } from "node:path";

/** Where the npm package keeps the real program, next to its `claude.cmd` shim. */
const NPM_EXE = ["node_modules", "@anthropic-ai", "claude-code", "bin", "claude.exe"];

/**
 * The `claude` program to start. `DC_CLAUDE_BIN` wins. On Windows, Node starts only real
 * programs (shell: false), not the `claude.cmd` / `claude.ps1` shims npm installs, so this looks
 * for `claude.exe`: on PATH, next to an npm shim on PATH, or where the native installer puts it.
 * Elsewhere, and when nothing is found, it is plain "claude" (the "not installed" message follows).
 */
export function findClaude(env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform, exists: (p: string) => boolean = existsSync, home: string = homedir()): string {
  if (env.DC_CLAUDE_BIN) return env.DC_CLAUDE_BIN;
  if (platform !== "win32") return "claude";
  const pathKey = Object.keys(env).find((k) => k.toLowerCase() === "path");
  const dirs = (pathKey ? (env[pathKey] ?? "") : "").split(";").map((d) => d.trim().replace(/^"|"$/g, "")).filter(Boolean);
  for (const dir of dirs) {
    const exe = win32.join(dir, "claude.exe");
    if (exists(exe)) return exe;
    if (exists(win32.join(dir, "claude.cmd"))) {
      const npm = win32.join(dir, ...NPM_EXE);
      if (exists(npm)) return npm;
    }
  }
  const native = win32.join(home, ".local", "bin", "claude.exe");
  return exists(native) ? native : "claude";
}
