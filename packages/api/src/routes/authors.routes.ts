import type { FastifyInstance } from "fastify";
import type { Db } from "../infra/db/db";

type AuthorsResponse = {
  meta: { total: number };
  data: { authors: string[] };
};

/**
 * Register the `/api/authors` route, which returns all distinct canonical authors.
 *
 * @param server - Fastify instance to attach the route to.
 * @param db - SQLite connection used to query `monthly_author_stats`.
 */
export async function registerAuthorsRoutes(server: FastifyInstance, db: Db): Promise<void> {
  server.get<{ Reply: AuthorsResponse }>(
    "/authors",
    {
      schema: {
        response: {
          200: {
            type: "object",
            required: ["meta", "data"],
            properties: {
              meta: {
                type: "object",
                required: ["total"],
                properties: { total: { type: "number" } },
              },
              data: {
                type: "object",
                required: ["authors"],
                properties: {
                  authors: { type: "array", items: { type: "string" } },
                },
              },
            },
          },
        },
      },
    },
    async (request) => {
      const stmt = db.prepare(`
        SELECT DISTINCT canonical_author
        FROM monthly_author_stats
        WHERE canonical_author IS NOT NULL AND canonical_author <> ''
        ORDER BY canonical_author ASC
      `);

      const rows = stmt.all() as { canonical_author: string }[];
      const authors = rows.map((r) => r.canonical_author);

      request.log.info(
        { total: authors.length, sample: authors.slice(0, 5) },
        "api.authors.rows"
      );

      return {
        meta: { total: authors.length },
        data: { authors },
      };
    }
  );
}

