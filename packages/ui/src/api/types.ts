export type AuthorsResponse = {
  meta: { total: number };
  data: { authors: string[] };
};

export type CommitRow = {
  month: string;
  canonical_author: string;
  commit_count: number;
};

export type CommitsResponse = {
  meta: { from: string; to: string; author?: string; rows: number };
  data: CommitRow[];
};

