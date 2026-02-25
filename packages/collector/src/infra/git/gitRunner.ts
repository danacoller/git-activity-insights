import { spawn } from "node:child_process";

export type GitRunOpts = {
  cwd?: string;

  /**
   * When provided, adds a temporary GitHub Authorization header via:
   *   git -c http.https://github.com/.extraHeader="AUTHORIZATION: basic <base64>"
   *
   * This avoids:
   * - embedding tokens in clone URLs
   * - writing tokens into .git/config
   */
  auth?: { githubToken: string };

  /**
   * If true, include stdout (trimmed) in thrown errors. Helpful for debugging.
   * Keep default false to avoid noisy logs / accidental info disclosure.
   */
  includeStdoutInError?: boolean;
};

type GitResult = { stdout: string; stderr: string };

const GIT_BIN = "git";
const DEFAULT_ENV = { ...process.env, GIT_TERMINAL_PROMPT: "0" };

export async function git(args: string[], opts: GitRunOpts = {}): Promise<void> {
  await gitOutput(args, opts).then(() => undefined);
}

export async function gitOutput(args: string[], opts: GitRunOpts = {}): Promise<string> {
  const res = await runGit(args, opts);
  return res.stdout;
}

async function runGit(args: string[], opts: GitRunOpts): Promise<GitResult> {
  const finalArgs = opts.auth ? [...gitAuthArgs(opts.auth.githubToken), ...args] : args;

  return await new Promise<GitResult>((resolve, reject) => {
    const child = spawn(GIT_BIN, finalArgs, {
      cwd: opts.cwd,
      env: DEFAULT_ENV,
      stdio: ["ignore", "pipe", "pipe"],
    });

    let stdout = "";
    let stderr = "";

    child.stdout.on("data", (d) => (stdout += d.toString("utf8")));
    child.stderr.on("data", (d) => (stderr += d.toString("utf8")));

    child.on("error", (err) => {
      // This error can include spawn metadata internally; callers must sanitize before logging.
      reject(err);
    });

    child.on("close", (code) => {
      if (code !== 0) {
        reject(buildGitError({ args, code, stderr, stdout, includeStdout: !!opts.includeStdoutInError }));
        return;
      }
      resolve({ stdout, stderr });
    });
  });
}

function buildGitError(input: {
  args: string[];
  code: number | null;
  stderr: string;
  stdout: string;
  includeStdout: boolean;
}): Error {
  // IMPORTANT: Use ONLY `args` in the message (safe). Never include `finalArgs` (would leak auth header).
  const base = `git ${input.args.join(" ")} failed (code=${String(input.code)}).`;

  const stderr = input.stderr.trim();
  const stdout = input.includeStdout ? input.stdout.trim() : "";

  const parts = [base];
  if (stderr) parts.push(`stderr: ${stderr}`);
  if (stdout) parts.push(`stdout: ${stdout}`);

  return new Error(parts.join(" "));
}

/**
 * GitHub PAT over HTTPS using Basic auth:
 * Authorization: basic base64("x-access-token:<token>")
 *
 * Passed as one-off `-c` config so it doesn't persist in repo config.
 * Scoped to github.com only.
 */
function gitAuthArgs(token: string): string[] {
  const b64 = Buffer.from(`x-access-token:${token}`, "utf8").toString("base64");
  const header = `AUTHORIZATION: basic ${b64}`;
  return ["-c", `http.https://github.com/.extraHeader=${header}`];
}
