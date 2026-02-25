import type { FastifyInstance } from "fastify";
import swagger from "@fastify/swagger";
import swaggerUi from "@fastify/swagger-ui";

/**
 * Register OpenAPI schema generation and Swagger UI routes on a Fastify server.
 *
 * @param server - Fastify instance to decorate with docs plugins.
 *
 * @remarks
 * After registration:
 * - JSON docs are available via the Swagger plugin.
 * - Swagger UI is served under `/docs`.
 */
export async function registerDocs(server: FastifyInstance): Promise<void> {
  await server.register(swagger, {
    openapi: {
      info: {
        title: "Git Activity Insights API",
        version: "1.0.0",
      },
    },
  });

  await server.register(swaggerUi, {
    routePrefix: "/docs",
  });
}

