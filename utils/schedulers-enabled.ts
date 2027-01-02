/**
 * In-process timers stay on unless explicitly disabled. Vercel sets VERCEL=1,
 * and those isolates must not start timers; cron hits the job routes instead.
 * ENABLE_IN_PROCESS_SCHEDULERS=true forces them back on, =false forces them off.
 */
export function inProcessSchedulersEnabled(): boolean {
  const flag = (process.env.ENABLE_IN_PROCESS_SCHEDULERS || "")
    .trim()
    .toLowerCase();
  if (["0", "false", "no", "off"].includes(flag)) return false;
  if (["1", "true", "yes", "on"].includes(flag)) return true;
  return !process.env.VERCEL;
}
