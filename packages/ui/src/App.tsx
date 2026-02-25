import { useEffect, useMemo, useState } from "react";
import { fetchAuthors, fetchCommits } from "./api/endpoints";
import type { CommitRow } from "./api/types";
import { Controls } from "./components/Controls";
import { CommitsChart } from "./chart/CommitsChart";
import type { ChartMode } from "./chart/transform";
import {
  allMonthsUpToToday,
  compareYYYYMM,
  isYYYYMM,
  lastNMonthsRange,
} from "./utils/month";

/**
 * Top-level application component for the Git Activity Insights UI.
 *
 * It loads authors, manages chart mode and date range state, fetches commit statistics,
 * and renders both the controls and the chart.
 */
export default function App() {
  const defaultRange = useMemo(() => lastNMonthsRange(6), []);
  const [authors, setAuthors] = useState<string[]>([]);
  const [mode, setMode] = useState<ChartMode>("single");
  const [selectedAuthor, setSelectedAuthor] = useState<string>("");

  const [from, setFrom] = useState(defaultRange.from);
  const [to, setTo] = useState(defaultRange.to);

  const [rows, setRows] = useState<CommitRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string>("");
  const monthOptions = useMemo(() => allMonthsUpToToday(2015), []);

  useEffect(() => {
    setError("");
    fetchAuthors()
      .then((res) => {
        const list = res.data.authors;
        setAuthors(list);
        setSelectedAuthor(list[0] ?? "");
      })
      .catch((e) => setError(String(e)));
  }, []);

  useEffect(() => {
    if (!isYYYYMM(from) || !isYYYYMM(to)) return;
    if (compareYYYYMM(from, to) > 0) return;

    setLoading(true);
    setError("");

    const authorParam = mode === "single" ? selectedAuthor : undefined;

    fetchCommits({ from, to, author: authorParam })
      .then((res) => setRows(res.data))
      .catch((e) => setError(String(e)))
      .finally(() => setLoading(false));
  }, [mode, selectedAuthor, from, to]);

  const fromValid = isYYYYMM(from);
  const toValid = isYYYYMM(to);

  const rangeHint = useMemo(() => {
    if (!fromValid || !toValid) return "Please use YYYY-MM format (e.g. 2025-09).";
    if (compareYYYYMM(from, to) > 0) return "`from` must be <= `to`.";
    return "";
  }, [from, to, fromValid, toValid]);

  return (
    <div style={{ fontFamily: "system-ui", padding: 16, maxWidth: 1100, margin: "0 auto" }}>
      <h2 style={{ margin: 0 }}>Git Activity Insights</h2>
      <div style={{ marginTop: 6, color: "#444" }}>
        Authors + commits-per-month chart (selected author or stacked).
      </div>

      <div style={{ marginTop: 14 }}>
        <Controls
          authors={authors}
          mode={mode}
          onModeChange={setMode}
          selectedAuthor={selectedAuthor}
          onAuthorChange={setSelectedAuthor}
          from={from}
          to={to}
          fromValid={fromValid}
          toValid={toValid}
          monthOptions={monthOptions}
          onFromChange={setFrom}
          onToChange={setTo}
        />
      </div>

      {rangeHint ? (
        <div style={{ marginTop: 10, padding: 10, border: "1px solid #ddd" }}>{rangeHint}</div>
      ) : null}

      {error ? (
        <pre
          style={{
            marginTop: 12,
            padding: 12,
            background: "#fff2f2",
            border: "1px solid #ffd0d0",
          }}
        >
          {error}
        </pre>
      ) : null}

      <div style={{ marginTop: 16 }}>
        {loading ? (
          <div>Loading…</div>
        ) : (
          <CommitsChart
            rows={rows}
            mode={mode}
            selectedAuthor={mode === "single" ? selectedAuthor : null}
          />
        )}
      </div>

      <details style={{ marginTop: 16 }}>
        <summary>Debug (first 50 rows)</summary>
        <pre style={{ whiteSpace: "pre-wrap" }}>{JSON.stringify(rows.slice(0, 50), null, 2)}</pre>
      </details>
    </div>
  );
}
