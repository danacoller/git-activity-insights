import type { FastifyInstance } from "fastify";
import type { Db } from "../infra/db/db";
import { registerDocs } from "../infra/docs/docs";
import { registerAuthorsRoutes } from "./authors.routes";
import { registerCommitsRoutes } from "./commits.routes";
import { registerReposRoutes } from "./repos.routes";

/**
 * Register all API routes and documentation plugins on the given Fastify instance.
 *
 * @param server - Fastify server instance to decorate with routes.
 * @param db - Shared SQLite connection used by downstream route handlers.
 */
export async function registerRoutes(server: FastifyInstance, db: Db): Promise<void> {
  await registerDocs(server);

  server.get("/health", async () => ({ ok: true }));

  await server.register(
    async (api) => {
      await registerAuthorsRoutes(api, db);
      await registerCommitsRoutes(api, db);
      await registerReposRoutes(api, db);
    },
    { prefix: "/api" }
  );
}

