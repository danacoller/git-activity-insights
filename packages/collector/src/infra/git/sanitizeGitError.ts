export type SanitizedGitError = {
  message: string;
  code?: string;
  errno?: number;
  syscall?: string;
  stderr?: string;
};

/**
 * Returns a safe subset of error fields for logging.
 * Never includes spawnargs, cmd, command, args, or env (would leak Authorization header).
 */
export function sanitizeGitError(err: unknown): SanitizedGitError {
  if (!err || typeof err !== "object") {
    return { message: String(err) };
  }

  const anyErr = err as Record<string, unknown>;
  const message =
    typeof anyErr.message === "string" ? anyErr.message : String(err);

  const sanitized: SanitizedGitError = { message };

  if (typeof anyErr.code === "string") {
    sanitized.code = anyErr.code;
  }

  if (typeof anyErr.errno === "number") {
    sanitized.errno = anyErr.errno;
  }

  if (typeof anyErr.syscall === "string") {
    sanitized.syscall = anyErr.syscall;
  }

  if (typeof anyErr.stderr === "string") {
    sanitized.stderr = anyErr.stderr;
  }

  return sanitized;
}
