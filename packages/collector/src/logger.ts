type Meta = Record<string, unknown>;

function log(level: "info" | "warn" | "error", msg: string, meta?: Meta) {
  const entry: Record<string, unknown> = {
    time: new Date().toISOString(),
    level,
    msg,
    ...(meta ?? {}),
  };
  // JSON lines (machine-readable logs)
  // eslint-disable-next-line no-console
  console.log(JSON.stringify(entry));
}

export const logger = {
  info: (msg: string, meta?: Meta) => log("info", msg, meta),
  warn: (msg: string, meta?: Meta) => log("warn", msg, meta),
  error: (msg: string, meta?: Meta) => log("error", msg, meta),
};

