import { useMemo } from "react";
import { Bar } from "react-chartjs-2";
import type { ChartOptions } from "chart.js";
import {
  BarElement,
  CategoryScale,
  Chart as ChartJS,
  Legend,
  LinearScale,
  Tooltip,
} from "chart.js";

import type { CommitRow } from "../api/types";
import type { ChartMode } from "./transform";
import { buildSeries } from "./transform";

ChartJS.register(BarElement, CategoryScale, LinearScale, Tooltip, Legend);

type Props = {
  rows: CommitRow[];
  mode: ChartMode;
  selectedAuthor: string | null;
};

/**
 * Render a bar chart of monthly commit counts for one or more authors.
 *
 * @param props.rows - Aggregated commit rows from the API.
 * @param props.mode - Chart mode: `"single"` (single selected author) or `"stacked"` across authors.
 * @param props.selectedAuthor - Author to highlight in `"single"` mode; ignored in `"stacked"` mode.
 */
export function CommitsChart({ rows, mode, selectedAuthor }: Props) {
  const { months, datasets } = useMemo(
    () => buildSeries(rows, mode, selectedAuthor),
    [rows, mode, selectedAuthor]
  );

  const data = useMemo(
    () => ({
      labels: months,
      datasets,
    }),
    [months, datasets]
  );

  const options: ChartOptions<"bar"> = useMemo(
    () => ({
      responsive: true,
      plugins: {
        legend: { position: "bottom" },
        tooltip: { enabled: true },
      },
      scales: {
        x: { stacked: mode === "stacked" },
        y: { stacked: mode === "stacked", beginAtZero: true },
      },
    }),
    [mode]
  );

  if (months.length === 0) {
    return <div>No data for this range.</div>;
  }

  return <Bar data={data} options={options} />;
}

