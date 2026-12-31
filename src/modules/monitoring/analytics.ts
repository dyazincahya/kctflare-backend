import { AppError } from "../../platform/errors";
import { log } from "../../platform/log";
import { METRICS_DATASET } from "../../platform/metrics";

const TIMEOUT_MS = 10_000;

export interface MetricsAccess {
  accountId: string;
  token: string;
}
export type Row = Record<string, unknown>;

const denied = () =>
  new AppError(502, "METRICS_ACCESS_DENIED", "Cloudflare menolak Account ID atau API token. Periksa keduanya dan pastikan izin token Account Analytics: Read.");
export const unavailable = () => new AppError(502, "METRICS_UNAVAILABLE", "Metrik tidak dapat dibaca dari Cloudflare. Coba lagi nanti.");

/** Runs one statement: https://developers.cloudflare.com/analytics/analytics-engine/sql-api/ */
export async function query({ accountId, token }: MetricsAccess, sql: string): Promise<Row[]> {
  let status: number | undefined;
  try {
    const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${accountId}/analytics_engine/sql`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}` },
      body: sql,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    status = response.status;
    if (response.ok) {
      const { data } = await response.json<{ data?: Row[] }>();
      if (Array.isArray(data)) return data;
    } else await response.body?.cancel();
  } catch (error) {
    log("warn", "metrics_query_failed", { status, error });
    throw unavailable();
  }
  log("warn", "metrics_query_failed", { status });
  // Cloudflare answers 400 or 404 to a malformed token or an unknown account.
  throw [400, 401, 403, 404].includes(status) ? denied() : unavailable();
}

/** False until the first request was recorded. Throws when the credentials do not work. */
export async function hasDataset(access: MetricsAccess) {
  const tables = await query(access, "SHOW TABLES");
  return tables.some((table) => Object.values(table).includes(METRICS_DATASET));
}
