import type { FastifyInstance } from "fastify";
import type { Db } from "../infra/db/db";
import type { ApiError } from "../types";
import type { CommitRow } from "../types";
import { z } from "zod";
import { MonthYYYYMM, assertFromTo } from "../infra/http/validators";
import { badRequest } from "../infra/http/httpErrors";

const CommitsQuery = z.object({
  from: MonthYYYYMM,
  to: MonthYYYYMM,
  author: z.string().min(1).optional(),
});

type CommitsResponse = {
  meta: { from: string; to: string; author?: string; rows: number };
  data: CommitRow[];
};

/**
 * Register the `/api/commits` route, which exposes monthly commit statistics.
 *
 * Query parameters:
 * - `from` / `to`: required, `YYYY-MM` strings (inclusive range).
 * - `author`: optional `canonical_author` string to filter by author.
 *
 * @param server - Fastify instance to register the route on.
 * @param db - SQLite connection used to query `monthly_author_stats`.
 */
export async function registerCommitsRoutes(server: FastifyInstance, db: Db): Promise<void> {
  server.get<{ Reply: CommitsResponse | ApiError }>(
    "/commits",
    {
      schema: {
        querystring: {
          type: "object",
          required: ["from", "to"],
          properties: {
            from: { type: "string", description: "YYYY-MM" },
            to: { type: "string", description: "YYYY-MM" },
            author: { type: "string", description: "Optional canonical_author" },
          },
        },
        response: {
          200: {
            type: "object",
            required: ["meta", "data"],
            properties: {
              meta: {
                type: "object",
                required: ["from", "to", "rows"],
                properties: {
                  from: { type: "string" },
                  to: { type: "string" },
                  author: { type: "string" },
                  rows: { type: "number" },
                },
              },
              data: {
                type: "array",
                items: {
                  type: "object",
                  required: ["month", "canonical_author", "commit_count"],
                  properties: {
                    month: { type: "string" },
                    canonical_author: { type: "string" },
                    commit_count: { type: "number" },
                  },
                },
              },
            },
          },
          400: {
            type: "object",
            required: ["error"],
            properties: {
              error: {
                type: "object",
                required: ["code", "message"],
                properties: {
                  code: { type: "string" },
                  message: { type: "string" },
                  details: {},
                },
              },
            },
          },
        },
      },
    },
    async (request, reply) => {
      const parsed = CommitsQuery.safeParse(request.query);
      if (!parsed.success) {
        return reply
          .code(400)
          .send(badRequest("INVALID_QUERY", "Invalid query params", parsed.error.flatten()));
      }

      const { from, to, author } = parsed.data;

      try {
        assertFromTo(from, to);
      } catch {
        return reply.code(400).send(badRequest("INVALID_RANGE", "from must be <= to"));
      }

      const sql = `
        SELECT month, canonical_author, commit_count
        FROM monthly_author_stats
        WHERE month >= ? AND month <= ?
          AND canonical_author IS NOT NULL AND canonical_author <> ''
          ${author ? "AND canonical_author = ?" : ""}
        ORDER BY month ASC, canonical_author ASC
      `;

      const args = author ? [from, to, author] : [from, to];
      const stmt = db.prepare(sql);
      const rows = stmt.all(...args) as CommitRow[];

      const data = rows.map((r) => ({
        month: r.month,
        canonical_author: r.canonical_author,
        commit_count: Number(r.commit_count),
      }));

      request.log.info(
        {
          from,
          to,
          author: author ?? null,
          rows: data.length,
          sample: data.slice(0, 3),
        },
        "api.commits.rows"
      );

      return {
        meta: { from, to, ...(author ? { author } : {}), rows: data.length },
        data,
      };
    }
  );
}

