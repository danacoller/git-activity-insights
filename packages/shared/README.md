## Shared (`@git-activity-insights/shared`)

This directory is reserved for a future shared package that can host:

- cross-service TypeScript types (e.g. `GitCommit`, `MonthlyAuthorStats`)
- small, pure utilities that do not depend on Node.js I/O
- any code that should be reused across `collector`, `api`, and `ui`.

At the moment this bootstrap does **not** include a compiled `@git-activity-insights/shared` package:

- there is **no** `package.json` in `packages/shared`
- no runtime code imports it.

You can safely ignore this directory until you decide to factor out shared types/utilities; the monorepo layout and workspace configuration already leave room for it.

