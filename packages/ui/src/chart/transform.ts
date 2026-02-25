import type { CommitRow } from "../api/types";

/** Display mode for the commits chart. */
export type ChartMode = "single" | "stacked";

/**
 * Transform a list of commit rows into chart labels and datasets.
 *
 * @param rows - Aggregated commit rows from the API.
 * @param mode - `"single"` to show only the selected author, `"stacked"` to include all authors.
 * @param selectedAuthor - Author to highlight in `"single"` mode; ignored in `"stacked"` mode.
 * @returns An object containing x-axis `months`, contributing `authors`, and Chart.js `datasets`.
 */
export function buildSeries(rows: CommitRow[], mode: ChartMode, selectedAuthor: string | null) {
  const months = uniq(rows.map((r) => r.month)).sort();
  const authors =
    mode === "single"
      ? selectedAuthor
        ? [selectedAuthor]
        : []
      : uniq(rows.map((r) => r.canonical_author)).sort();

  const countByMonthAuthor = new Map<string, number>();
  for (const r of rows) {
    countByMonthAuthor.set(key(r.month, r.canonical_author), Number(r.commit_count) || 0);
  }

  const datasets = authors.map((author) => {
    const { backgroundColor, borderColor } = colorsForAuthor(author);
    return {
      label: author,
      data: months.map((m) => countByMonthAuthor.get(key(m, author)) ?? 0),
      backgroundColor,
      borderColor,
      borderWidth: 1,
    };
  });

  return { months, authors, datasets };
}

function key(month: string, author: string): string {
  return `${month}__${author}`;
}

function uniq<T>(arr: T[]): T[] {
  return Array.from(new Set(arr));
}

function colorsForAuthor(author: string): { backgroundColor: string; borderColor: string } {
  // Simple string hash → stable hue per author
  let hash = 0;
  for (let i = 0; i < author.length; i += 1) {
    hash = (hash << 5) - hash + author.charCodeAt(i);
    hash |= 0; // force 32-bit
  }
  const hue = ((hash % 360) + 360) % 360;
  const backgroundColor = `hsla(${hue}, 70%, 78%, 0.75)`; // pastel
  const borderColor = `hsla(${hue}, 70%, 45%, 1)`;
  return { backgroundColor, borderColor };
}

