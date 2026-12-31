import { AppError } from "../../platform/errors";
import { COLUMN, METRICS_DATASET } from "../../platform/metrics";
import { readAccess } from "./access";
import { hasDataset, query, type MetricsAccess, type Row, unavailable } from "./analytics";

const HOUR = 3600;
const DAY = 24 * HOUR;
/** Days start at midnight in Jakarta, which has no daylight saving time. */
const TIME_ZONE = "Asia/Jakarta";
const UTC_OFFSET = 7 * HOUR;

export const RANGES = ["24h", "7d", "30d"] as const;
type Range = (typeof RANGES)[number];
const PERIODS: Record<Range, { step: number; count: number; label: Intl.DateTimeFormatOptions }> = {
  "24h": { step: HOUR, count: 24, label: { hour: "2-digit", minute: "2-digit" } },
  "7d": { step: DAY, count: 7, label: { day: "numeric", month: "short" } },
  "30d": { step: DAY, count: 30, label: { day: "numeric", month: "short" } },
};

export interface Metrics {
  buckets: { label: string; ok: number; failed: number }[];
  p95LatencyMs: number;
  failingEndpoints: { method: string; route: string; failed: number; total: number }[];
}

const CACHE_MS = 60_000;
const cache = new Map<string, { value: Metrics; expiresAt: number }>();

export async function readMetrics(env: Pick<Env, "DB" | "APP_SECRET">, range: Range): Promise<Metrics> {
  const access = await readAccess(env);
  if (!access) throw new AppError(409, "METRICS_NOT_CONFIGURED", "Akses metrik belum diisi.");
  const key = `${access.accountId}:${range}`;
  const cached = cache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.value;
  const value = await load(access, range);
  cache.set(key, { value, expiresAt: Date.now() + CACHE_MS });
  return value;
}

// Large counts may arrive as text, and a quantile over no rows is not a number.
const number = (value: unknown) => Number(value) || 0;

async function load(access: MetricsAccess, range: Range): Promise<Metrics> {
  const { step, count, label } = PERIODS[range];
  const lastSlot = Math.floor((Date.now() / 1000 + UTC_OFFSET) / step);
  const firstSlot = lastSlot - count + 1;
  // One stored row stands for _sample_interval requests. Only numbers computed here enter the SQL.
  const from = `FROM ${METRICS_DATASET} WHERE timestamp >= toDateTime(${firstSlot * step - UTC_OFFSET})`;
  const counts = `sum(_sample_interval) AS total, sumIf(_sample_interval, ${COLUMN.status} >= 400) AS failed`;

  const [slots, latency, endpoints] = await Promise.all([
    query(access, `SELECT intDiv(toUInt32(timestamp) + ${UTC_OFFSET}, ${step}) AS slot, ${counts} ${from} GROUP BY slot`),
    query(access, `SELECT quantileExactWeighted(0.95)(${COLUMN.durationMs}, _sample_interval) AS p95 ${from}`),
    query(
      access,
      `SELECT ${COLUMN.method} AS method, ${COLUMN.route} AS route, ${counts} ${from} GROUP BY method, route HAVING failed > 0 ORDER BY failed DESC LIMIT 10`,
    ),
  ]).catch(async (): Promise<Row[][]> => {
    // The table does not exist before the first recorded request. That is an empty chart, not an error.
    if (await hasDataset(access)) throw unavailable();
    return [[], [], []];
  });

  const bySlot = new Map(slots!.map((row) => [number(row.slot), row]));
  const format = new Intl.DateTimeFormat("id-ID", { ...label, timeZone: TIME_ZONE });
  return {
    buckets: Array.from({ length: count }, (_, index) => {
      const slot = firstSlot + index;
      const row = bySlot.get(slot);
      const failed = number(row?.failed);
      return { label: format.format((slot * step - UTC_OFFSET) * 1000), ok: number(row?.total) - failed, failed };
    }),
    p95LatencyMs: Math.round(number(latency![0]?.p95)),
    failingEndpoints: endpoints!.map((row) => ({
      method: String(row.method),
      route: String(row.route),
      failed: number(row.failed),
      total: number(row.total),
    })),
  };
}
