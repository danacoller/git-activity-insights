/**
 * Env parsing/validation helpers. Non-breaking: existing config loading
 * continues to use process.env directly; this module is for optional use.
 */
export function getEnvVar(key: string): string | undefined {
  return process.env[key]?.trim();
}
