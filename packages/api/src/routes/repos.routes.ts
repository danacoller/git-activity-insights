import type { FastifyInstance } from "fastify";
import type { Db } from "../infra/db/db";

type ReposResponse =
  | { meta: { total: number }; data: { repos: string[] } }
  | { error: { code: string; message: string } };

/**
 * Register the `/api/repos` route, which lists distinct repository names when available.
 *
 * @param server - Fastify instance to attach the route to.
 * @param db - SQLite connection used to query the optional `repos` table.
 *
 * @remarks
 * If the `repos` table is missing or another DB error occurs, the handler responds with a 501
 * and a simple `{ error: { code, message } }` payload instead of throwing.
 */
export async function registerReposRoutes(server: FastifyInstance, db: Db): Promise<void> {
  server.get<{ Reply: ReposResponse }>(
    "/repos",
    {
      schema: {
        response: {
          200: {
            type: "object",
            properties: {
              meta: {
                type: "object",
                properties: { total: { type: "number" } },
              },
              data: {
                type: "object",
                properties: {
                  repos: { type: "array", items: { type: "string" } },
                },
              },
            },
          },
          501: {
            type: "object",
            properties: {
              error: {
                type: "object",
                properties: { code: { type: "string" }, message: { type: "string" } },
              },
            },
          },
        },
      },
    },
    async (request, reply) => {
      try {
        const stmt = db.prepare(`
          SELECT DISTINCT name
          FROM repos
          WHERE name IS NOT NULL AND name <> ''
          ORDER BY name ASC
        `);
        const rows = stmt.all() as { name: string }[];
        const repos = rows.map((r) => r.name);

        request.log.info(
          { total: repos.length, sample: repos.slice(0, 5) },
          "api.repos.rows"
        );

        return { meta: { total: repos.length }, data: { repos } };
      } catch (err) {
        request.log.error({ err }, "api.repos.error");
        return reply.code(501).send({
          error: {
            code: "NOT_IMPLEMENTED",
            message: "repos endpoint is optional (no repos table found)",
          },
        });
      }
    }
  );
}

