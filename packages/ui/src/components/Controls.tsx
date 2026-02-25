import type { ChartMode } from "../chart/transform";

type Props = {
  authors: string[];
  mode: ChartMode;
  onModeChange: (m: ChartMode) => void;

  selectedAuthor: string;
  onAuthorChange: (a: string) => void;

  from: string;
  to: string;
  fromValid: boolean;
  toValid: boolean;
  monthOptions: string[];
  onFromChange: (v: string) => void;
  onToChange: (v: string) => void;
};

/**
 * Controls for selecting chart mode, author, and month range.
 *
 * This component is stateless and driven entirely by props.
 */
export function Controls(props: Props) {
  const {
    authors,
    mode,
    onModeChange,
    selectedAuthor,
    onAuthorChange,
    from,
    to,
    fromValid,
    toValid,
    monthOptions,
    onFromChange,
    onToChange,
  } = props;

  return (
    <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "end" }}>
      <label>
        Mode
        <div>
          <select value={mode} onChange={(e) => onModeChange(e.target.value as ChartMode)}>
            <option value="single">Selected author</option>
            <option value="stacked">Stacked across authors</option>
          </select>
        </div>
      </label>

      <label>
        Author
        <div>
          <select
            value={selectedAuthor}
            onChange={(e) => onAuthorChange(e.target.value)}
            disabled={mode !== "single"}
          >
            {authors.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>
        </div>
      </label>

      <label>
        From (YYYY-MM)
        <div>
          <select
            value={from}
            onChange={(e) => onFromChange(e.target.value)}
            style={fromValid ? undefined : { borderColor: "#dc2626", backgroundColor: "#fef2f2" }}
          >
            {monthOptions.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        </div>
      </label>

      <label>
        To (YYYY-MM)
        <div>
          <select
            value={to}
            onChange={(e) => onToChange(e.target.value)}
            style={toValid ? undefined : { borderColor: "#dc2626", backgroundColor: "#fef2f2" }}
          >
            {monthOptions.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        </div>
      </label>
    </div>
  );
}

