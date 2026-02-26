import { describe, expect, it } from "vitest";

import { repoKey } from "../src/utils/repoKey";

describe("repoKey", () => {
  it("prefers fullName when present", () => {
    const key = repoKey({ name: "repo-a", fullName: "owner/repo-a" } as any);
    expect(key).toBe("owner/repo-a");
  });

  it("falls back to name when fullName is missing", () => {
    const key = repoKey({ name: "repo-b" } as any);
    expect(key).toBe("repo-b");
  });
});

