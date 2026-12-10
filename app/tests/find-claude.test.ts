import { describe, expect, it } from "vitest";
import { findClaude } from "../src/server/providers/find-claude.ts";

/** Finding the `claude` program, so Windows works without DC_CLAUDE_BIN. */

const has = (...paths: string[]) => (p: string) => paths.includes(p);

describe("findClaude", () => {
  it("DC_CLAUDE_BIN wins on every system", () => {
    expect(findClaude({ DC_CLAUDE_BIN: "D:\\tools\\claude.exe", PATH: "C:\\bin" }, "win32", has("C:\\bin\\claude.exe"), "C:\\Users\\me")).toBe("D:\\tools\\claude.exe");
    expect(findClaude({ DC_CLAUDE_BIN: "/opt/claude" }, "darwin", has(), "/home/me")).toBe("/opt/claude");
  });

  it("outside Windows it is plain claude", () => {
    expect(findClaude({ PATH: "/usr/bin" }, "linux", has("/usr/bin/claude.exe"), "/home/me")).toBe("claude");
  });

  it("on Windows: a claude.exe on PATH (the variable may be called Path)", () => {
    expect(findClaude({ Path: "C:\\a;C:\\b" }, "win32", has("C:\\b\\claude.exe"), "C:\\Users\\me")).toBe("C:\\b\\claude.exe");
  });

  it("on Windows: the program behind an npm claude.cmd shim", () => {
    const exe = "C:\\node\\bin\\node_modules\\@anthropic-ai\\claude-code\\bin\\claude.exe";
    expect(findClaude({ PATH: "C:\\node\\bin" }, "win32", has("C:\\node\\bin\\claude.cmd", exe), "C:\\Users\\me")).toBe(exe);
  });

  it("on Windows: the native installer's place, else plain claude", () => {
    expect(findClaude({ PATH: "C:\\x" }, "win32", has("C:\\Users\\me\\.local\\bin\\claude.exe"), "C:\\Users\\me")).toBe("C:\\Users\\me\\.local\\bin\\claude.exe");
    expect(findClaude({ PATH: "C:\\x" }, "win32", has(), "C:\\Users\\me")).toBe("claude");
  });
});
