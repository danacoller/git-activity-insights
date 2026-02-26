import { describe, expect, it, vi } from "vitest";

import { nowIso } from "../src/utils/time";

describe("nowIso", () => {
  it("returns current time in ISO format", () => {
    const fixed = new Date("2024-01-02T03:04:05.000Z");
    vi.useFakeTimers();
    vi.setSystemTime(fixed);

    try {
      const value = nowIso();
      expect(value).toBe(fixed.toISOString());
    } finally {
      vi.useRealTimers();
    }
  });
});

