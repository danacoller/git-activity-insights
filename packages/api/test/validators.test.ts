import { describe, expect, it } from "vitest";

import { MonthYYYYMM, assertFromTo, yyyymmToInt } from "../src/infra/http/validators";

describe("MonthYYYYMM schema", () => {
  it("accepts valid YYYY-MM values", () => {
    expect(MonthYYYYMM.parse("2024-01")).toBe("2024-01");
    expect(MonthYYYYMM.parse("1999-12")).toBe("1999-12");
  });

  it("rejects invalid month strings", () => {
    expect(() => MonthYYYYMM.parse("2024-1")).toThrow();
    expect(() => MonthYYYYMM.parse("2024-13")).toThrow();
    expect(() => MonthYYYYMM.parse("abcd-ef")).toThrow();
  });
});

describe("yyyymmToInt", () => {
  it("converts YYYY-MM to sortable integer", () => {
    expect(yyyymmToInt("2024-01")).toBe(202401);
    expect(yyyymmToInt("1999-12")).toBe(199912);
  });
});

describe("assertFromTo", () => {
  it("does not throw when from <= to", () => {
    expect(() => assertFromTo("2024-01", "2024-01")).not.toThrow();
    expect(() => assertFromTo("2024-01", "2024-02")).not.toThrow();
  });

  it("throws when from > to", () => {
    expect(() => assertFromTo("2024-02", "2024-01")).toThrow("from must be <= to");
  });
});

