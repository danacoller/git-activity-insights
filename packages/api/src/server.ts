import type { FastifyInstance } from "fastify";

import { createServer } from "./app/createServer";
import { loadApiEnv } from "./config";

export { createServer } from "./app/createServer";

/**
 * CLI entrypoint that boots the Fastify API server and begins listening for requests.
 *
 * @returns A promise that resolves when the server has started listening or rejects on startup failure.
 *
 * @remarks
 * Side effects:
 * - Reads environment variables via `loadApiEnv` (e.g. `DATA_DIR`, `API_PORT` / `PORT`).
 * - Opens a SQLite database connection inside `createServer`.
 * - Binds to `0.0.0.0:{port}` and logs startup messages.
 *
 * On unrecoverable startup errors, the process exits with status code 1.
 */
async function main() {
  const { port } = loadApiEnv();
  const server: FastifyInstance = createServer();
  const host = "0.0.0.0";

  try {
    await server.listen({ port, host });
    server.log.info(`Server listening on port ${port}`);
  } catch (err) {
    server.log.error(err);
    process.exit(1);
  }
}

if (require.main === module) {
  void main();
}
