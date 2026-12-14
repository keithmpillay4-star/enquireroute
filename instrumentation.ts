/**
 * Runs once when the server starts (Next.js instrumentation). Starts the retention sweep: delete
 * enquiries older than RETENTION_DAYS at start-up and every 6 hours. Logs counts only, never text.
 */
const SWEEP_EVERY_MS = 6 * 60 * 60 * 1000;

export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { getDb } = await import("./db/client");
  const { retentionDays, runRetention } = await import("./lib/retention");

  const sweep = () => {
    const days = retentionDays();
    if (days <= 0) return;
    try {
      const n = runRetention(getDb(), days, Date.now());
      if (n > 0) console.log(`retention: deleted ${n} enquiries older than ${days} days`);
    } catch {
      console.error("retention: sweep failed (the database may not be set up yet)");
    }
  };
  sweep();
  setInterval(sweep, SWEEP_EVERY_MS).unref();
}
