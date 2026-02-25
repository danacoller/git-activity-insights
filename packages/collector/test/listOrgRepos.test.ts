import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { listOrgRepos } from "../src/github/listOrgRepos";

type MockResponse = {
  ok: boolean;
  status: number;
  statusText: string;
  json: () => Promise<unknown>;
  text: () => Promise<string>;
};

function makeRes(body: unknown, ok = true, status = 200, statusText = "OK"): MockResponse {
  return {
    ok,
    status,
    statusText,
    json: async () => body,
    text: async () => JSON.stringify(body),
  };
}

describe("listOrgRepos", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    (globalThis as any).fetch = fetchMock;
  });

  afterEach(() => {
    const g = globalThis as Record<string, unknown>;
    // eslint-disable-next-line @typescript-eslint/no-dynamic-delete
    delete (g as any).fetch;
  });

  it("paginates until empty array", async () => {
    fetchMock
      .mockResolvedValueOnce(
        makeRes([
          { name: "r1", clone_url: "https://x/r1.git", default_branch: "main", archived: false },
          { name: "r2", clone_url: "https://x/r2.git", default_branch: "main", archived: true },
        ])
      )
      .mockResolvedValueOnce(
        makeRes([{ name: "r3", clone_url: "https://x/r3.git", default_branch: "master", archived: false }])
      )
      .mockResolvedValueOnce(makeRes([]));

    const repos = await listOrgRepos({ orgName: "wix" });

    expect(repos.map((r) => r.name)).toEqual(["r1", "r2", "r3"]);
    expect(fetchMock).toHaveBeenCalledTimes(3);

    const firstUrl = String(fetchMock.mock.calls[0][0]);
    expect(firstUrl).toContain("/orgs/wix/repos");
    expect(firstUrl).toContain("per_page=100");
    expect(firstUrl).toContain("page=1");
  });

  it("adds Authorization header when token provided", async () => {
    fetchMock.mockResolvedValueOnce(makeRes([]));

    await listOrgRepos({ orgName: "wix", githubToken: "secret" });

    const init = fetchMock.mock.calls[0][1] as any;
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBe("Bearer secret");
  });
});

