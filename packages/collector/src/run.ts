export { main } from "./main";

// Preserve CLI when executed as node dist/run.js
if (require.main === module) {
  // eslint-disable-next-line @typescript-eslint/no-floating-promises
  require("./main").main();
}
