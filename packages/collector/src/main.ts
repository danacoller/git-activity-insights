import { main as runPipelineMain } from "./app/runPipeline";

export async function main(): Promise<void> {
  return runPipelineMain();
}

// CLI entrypoint
if (require.main === module) {
  // eslint-disable-next-line @typescript-eslint/no-floating-promises
  main();
}
