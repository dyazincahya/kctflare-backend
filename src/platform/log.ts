const SENSITIVE_KEY = /password|secret|token|authorization|cookie|credential|api[-_]?key|otp|^code$/i;
const REDACTED = "[redacted]";

// Drizzle ends its message with "params: <bound values>", which can be emails, tokens or hashes.
const withoutQueryParams = (message: string) => message.replace(/^params:[\s\S]*/m, `params: ${REDACTED}`);

function redact(value: unknown, depth = 0): unknown {
  if (value instanceof Error) {
    const message = withoutQueryParams(value.message);
    return {
      name: value.name,
      message,
      stack: value.stack?.replace(value.message, () => message),
      ...(value.cause !== undefined && depth < 5 && { cause: redact(value.cause, depth + 1) }),
    };
  }
  if (typeof value === "string") return withoutQueryParams(value);
  if (typeof value !== "object" || value === null) return value;
  if (depth >= 5) return "[truncated]";
  if (Array.isArray(value)) return value.map((item) => redact(item, depth + 1));
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [key, SENSITIVE_KEY.test(key) ? REDACTED : redact(item, depth + 1)]),
  );
}

/** Writes one JSON line that Workers Logs indexes by field. Do not put secrets in `event`. */
export function log(level: "info" | "warn" | "error", event: string, fields: Record<string, unknown> = {}) {
  console[level](JSON.stringify({ level, event, ...(redact(fields) as object) }));
}
