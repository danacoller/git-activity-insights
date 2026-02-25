## UI (`ui`)

**Purpose:** React + Vite single-page app that visualises monthly commit activity per author using Chart.js, backed by the Git Activity Insights API.

It renders:

- a set of controls for author and date-range selection
- a bar chart of commits per month (single-author or stacked across authors)
- basic debug output of the underlying data.

### Key entrypoints

- `src/main.tsx` – bootstraps React and renders `App` into `#root`.
- `src/App.tsx` – main page container:
  - loads authors from `/api/authors`
  - manages current chart mode (`single` vs `stacked`), selected author, and `from`/`to` month range
  - calls `/api/commits` when inputs change and passes the results into the chart.
- `src/components/Controls.tsx` – UI for chart mode, author select, and month range pickers.
- `src/chart/CommitsChart.tsx` – wrapper around `react-chartjs-2` and Chart.js bar chart.
- `src/chart/transform.ts` – transforms API `CommitRow` data into chart datasets (by author and month).
- `src/api/client.ts` – thin `fetch` wrapper with JSON + error handling.
- `src/api/endpoints.ts` – convenience functions for calling `/api/authors` and `/api/commits`.

### Running the UI locally

From the repo root:

```bash
cd packages/ui
npm install   # if you have not already run npm install at the repo root
npm run dev
```

- Vite serves the UI at `http://localhost:5173`.
- During development, Vite proxies `/api` requests to `http://localhost:3001` (see `vite.config.ts`), so you must have the API running locally:

  ```bash
  # in another shell
  cd packages/api
  export DATA_DIR=./data
  npm run dev
  ```

### How it uses shared data paths

- The UI does **not** access SQLite or the filesystem directly.
- Instead, it:
  - reads authors from `GET /api/authors`
  - reads monthly stats from `GET /api/commits?from=YYYY-MM&to=YYYY-MM[&author=...]`.
- As long as the API is pointed at the same `DATA_DIR` that the collector used, the UI will reflect the current state of `monthly_author_stats`.

# React + TypeScript + Vite

This template provides a minimal setup to get React working in Vite with HMR and some ESLint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Babel](https://babeljs.io/) (or [oxc](https://oxc.rs) when used in [rolldown-vite](https://vite.dev/guide/rolldown)) for Fast Refresh
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/) for Fast Refresh

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the ESLint configuration

If you are developing a production application, we recommend updating the configuration to enable type-aware lint rules:

```js
export default defineConfig([
  globalIgnores(['dist']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      // Other configs...

      // Remove tseslint.configs.recommended and replace with this
      tseslint.configs.recommendedTypeChecked,
      // Alternatively, use this for stricter rules
      tseslint.configs.strictTypeChecked,
      // Optionally, add this for stylistic rules
      tseslint.configs.stylisticTypeChecked,

      // Other configs...
    ],
    languageOptions: {
      parserOptions: {
        project: ['./tsconfig.node.json', './tsconfig.app.json'],
        tsconfigRootDir: import.meta.dirname,
      },
      // other options...
    },
  },
])
```

You can also install [eslint-plugin-react-x](https://github.com/Rel1cx/eslint-react/tree/main/packages/plugins/eslint-plugin-react-x) and [eslint-plugin-react-dom](https://github.com/Rel1cx/eslint-react/tree/main/packages/plugins/eslint-plugin-react-dom) for React-specific lint rules:

```js
// eslint.config.js
import reactX from 'eslint-plugin-react-x'
import reactDom from 'eslint-plugin-react-dom'

export default defineConfig([
  globalIgnores(['dist']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      // Other configs...
      // Enable lint rules for React
      reactX.configs['recommended-typescript'],
      // Enable lint rules for React DOM
      reactDom.configs.recommended,
    ],
    languageOptions: {
      parserOptions: {
        project: ['./tsconfig.node.json', './tsconfig.app.json'],
        tsconfigRootDir: import.meta.dirname,
      },
      // other options...
    },
  },
])
```
