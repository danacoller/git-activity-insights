export type MonthlyAuthorStats = {
  month: string; // YYYY-MM
  canonical_author: string;
  commit_count: number;
  active_days?: number;
  repo_count?: number;
};

