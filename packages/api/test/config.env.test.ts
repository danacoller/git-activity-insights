import { afterEach, describe, expect, it } from "vitest";

import { loadApiEnv } from "../src/config";

const originalDataDir = process.env.DATA_DIR;
const originalApiPort = process.env.API_PORT;
const originalPort = process.env.PORT;

afterEach(() => {
  if (originalDataDir !== undefined) {
    process.env.DATA_DIR = originalDataDir;
  } else {
    delete process.env.DATA_DIR;
  }

  if (originalApiPort !== undefined) {
    process.env.API_PORT = originalApiPort;
  } else {
    delete process.env.API_PORT;
  }

  if (originalPort !== undefined) {
    process.env.PORT = originalPort;
  } else {
    delete process.env.PORT;
  }
});

describe("loadApiEnv", () => {
  it("uses defaults when env vars are not set", () => {
    delete process.env.DATA_DIR;
    delete process.env.API_PORT;
    delete process.env.PORT;

    const env = loadApiEnv();
    expect(env).toEqual({ dataDir: "/data", port: 3001 });
  });

  it("prefers API_PORT over PORT when both are set", () => {
    process.env.DATA_DIR = "/custom";
    process.env.API_PORT = "4000";
    process.env.PORT = "5000";

    const env = loadApiEnv();
    expect(env).toEqual({ dataDir: "/custom", port: 4000 });
  });
});

