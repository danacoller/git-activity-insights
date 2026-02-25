export type ApiEnv = {
  dataDir: string;
  port: number;
};

export function loadApiEnv(): ApiEnv {
  const dataDir = process.env.DATA_DIR ?? "/data";
  const port = Number(process.env.API_PORT ?? process.env.PORT ?? 3001);
  return { dataDir, port };
}

