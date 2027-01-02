export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    // Background jobs must never take down server boot: a failure here is
    // logged and otherwise ignored so the process keeps serving requests.
    try {
      const { inProcessSchedulersEnabled } =
        await import("./utils/schedulers-enabled");
      if (!inProcessSchedulersEnabled()) {
        console.warn(
          "[instrumentation] In-process schedulers disabled; cron routes own the jobs"
        );
        return;
      }
      const { startFlowScheduler } =
        await import("./utils/email/flow-scheduler");
      startFlowScheduler();
      const { startMobilePushScheduler } =
        await import("./utils/notifications/scheduler");
      startMobilePushScheduler();
    } catch (error) {
      console.error(
        "[instrumentation] Failed to start background jobs:",
        error
      );
    }
  }
}
