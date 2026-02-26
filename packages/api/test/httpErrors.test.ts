import { describe, expect, it } from "vitest";

import { badRequest } from "../src/infra/http/httpErrors";

describe("badRequest", () => {
  it("builds an ApiError payload without details", () => {
    const err = badRequest("INVALID_QUERY", "message");
    expect(err).toEqual({
      error: {
        code: "INVALID_QUERY",
        message: "message",
      },
    });
  });

  it("includes details when provided", () => {
    const details = { field: "from" };
    const err = badRequest("INVALID_RANGE", "from must be <= to", details);
    expect(err).toEqual({
      error: {
        code: "INVALID_RANGE",
        message: "from must be <= to",
        details,
      },
    });
  });
});

