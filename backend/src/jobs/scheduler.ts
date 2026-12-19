import { inTransaction } from '../db/pool';
import { env } from '../config/env';
import { closeCompletedRequirements } from './auto-close';

const HOUR_MS = 60 * 60 * 1000;

/** Run the hourly maintenance job in-process; PostgreSQL elects one instance. */
export function startBackgroundJobs() {
  let interval: NodeJS.Timeout | undefined;
  const runAutoClose = () => {
    void closeCompleted().catch((error) => {
      process.stderr.write(`Background auto-close failed: ${error instanceof Error ? error.message : 'unknown error'}\n`);
    });
  };

  const delayToNextHour = HOUR_MS - (Date.now() % HOUR_MS);
  const firstRun = setTimeout(() => {
    runAutoClose();
    interval = setInterval(runAutoClose, HOUR_MS);
    interval.unref();
  }, delayToNextHour);
  firstRun.unref();

  return {
    close() {
      clearTimeout(firstRun);
      if (interval) clearInterval(interval);
    },
  };
}

async function closeCompleted() {
  await inTransaction((client) => closeCompletedRequirements(client, env.autoCloseDays));
}
