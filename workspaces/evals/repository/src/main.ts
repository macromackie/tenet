import { config } from "./config.ts";
import { routes } from "./http/routes.ts";
import { runSchedules } from "./queue/timer.ts";
import { runNextJob } from "./queue/worker.ts";

const BETWEEN_SCHEDULE_CHECKS = 60_000;
const WHEN_IDLE = 1_000;

Bun.serve({ port: config.port, routes });

setInterval(() => runSchedules().catch(console.error), BETWEEN_SCHEDULE_CHECKS);

for (;;) {
  // The queue records a job that fails. Reaching the catch means the database itself is out of reach.
  const ran = await runNextJob().catch((error) => {
    console.error(error);
    return false;
  });
  if (!ran) await Bun.sleep(WHEN_IDLE);
}
