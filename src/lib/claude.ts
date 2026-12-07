import { spawn } from "node:child_process";
import os from "node:os";

/**
 * Runs the locally installed Claude Code headlessly (`claude -p`) with the
 * user's own Claude login and returns its schema-validated JSON output.
 */

export type ClaudeRun = {
  system: string;
  prompt: string;
  schema: object;
  /** Built-in tools to allow, e.g. ["WebSearch"]. Default: none. */
  tools?: string[];
  timeoutMs?: number;
};

export function runClaude({ system, prompt, schema, tools = [], timeoutMs = 4 * 60_000 }: ClaudeRun) {
  const args = [
    "-p",
    "--safe-mode", // skip the user's MCP servers, plugins and CLAUDE.md: small, predictable context
    "--tools", tools.join(","),
    ...(tools.length ? ["--allowedTools", ...tools] : []),
    "--no-session-persistence",
    "--output-format", "json",
    "--json-schema", JSON.stringify(schema),
    "--system-prompt", system,
    "--model", process.env.BRIEF_MODEL ?? "sonnet",
  ];
  // Don't hand broker credentials to the child process.
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([k]) => !k.startsWith("GROWW_")),
  ) as NodeJS.ProcessEnv;

  return new Promise<{ output: unknown; costUsd: number | null }>((resolve, reject) => {
    const child = spawn(/*turbopackIgnore: true*/ process.env.CLAUDE_BIN ?? "claude", args, { cwd: os.tmpdir(), env });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error("Claude Code took too long to respond."));
    }, timeoutMs);

    child.stdout.on("data", (d) => (stdout += d));
    child.stderr.on("data", (d) => (stderr += d));
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(new Error(`Couldn't start Claude Code (${e.message}). Is \`claude\` installed and on your PATH?`));
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      let json;
      try {
        json = JSON.parse(stdout);
      } catch {
        return reject(new Error(stderr.trim() || stdout.trim() || `Claude Code exited with code ${code}.`));
      }
      if (json.is_error || !json.structured_output) {
        return reject(new Error(String(json.result || "Claude Code returned no structured output.")));
      }
      resolve({ output: json.structured_output, costUsd: json.total_cost_usd ?? null });
    });
    child.stdin.end(prompt);
  });
}
