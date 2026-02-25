import Fastify, { FastifyInstance } from "fastify";

import { loadApiEnv } from "../config";
import { openDb } from "../infra/db/connection";
import { registerRoutes } from "../routes";

/**
 * Create and configure the Fastify server for the Git Activity Insights API.
 *
 * @returns A Fastify instance with routes, Swagger docs, and a shared SQLite connection wired in.
 *
 * @remarks
 * Side effects:
 * - Reads environment variables via `loadApiEnv` to determine `dataDir` and implicit DB path.
 * - Opens a SQLite database connection with `openDb(dataDir)`.
 * - Registers an `onClose` hook to close the DB when the server shuts down.
 * - Registers all HTTP routes and documentation via `registerRoutes`.
 */
export function createServer(): FastifyInstance {
  const server = Fastify({ logger: true });

  const { dataDir } = loadApiEnv();
  const db = openDb(dataDir);

  server.addHook("onClose", async () => {
    db.close();
  });

  // Register routes as a Fastify plugin so they are wired up
  // during the boot phase before the server starts listening.
  void server.register(async (instance) => {
    await registerRoutes(instance, db);
  });

  return server;
}

