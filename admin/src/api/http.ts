import { ApiError, type AdminApi } from "./types";

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api/admin${path}`, {
      method,
      headers: body === undefined ? undefined : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError("NETWORK", "Server tidak dapat dihubungi. Periksa koneksi lalu coba lagi.");
  }
  if (!response.ok) {
    const payload = (await response.json().catch(() => null)) as {
      error?: { code?: string; message?: string; requestId?: string; fields?: { message: string }[] };
    } | null;
    // Rules the forms do not check themselves are explained per field.
    const details = new Set(payload?.error?.fields?.map((field) => field.message));
    throw new ApiError(
      payload?.error?.code ?? `HTTP_${response.status}`,
      [payload?.error?.message ?? `Server membalas dengan status ${response.status}.`, ...details].join(" "),
      payload?.error?.requestId,
    );
  }
  return (response.status === 204 ? undefined : await response.json()) as T;
}

const id = encodeURIComponent;
const query = (params: object) =>
  new URLSearchParams(Object.entries(params).filter(([, value]) => value !== "").map(([key, value]) => [key, String(value)]));

export const api: AdminApi = {
  me: () =>
    request<Awaited<ReturnType<AdminApi["me"]>>>("GET", "/session").catch((error: ApiError) => {
      if (error.code === "UNAUTHORIZED") return null;
      throw error;
    }),
  signIn: (username, password) => request("POST", "/session", { username, password }),
  signOut: () => request("DELETE", "/session"),
  changePassword: (currentPassword, newPassword) => request("PUT", "/account/password", { currentPassword, newPassword }),
  updateAccount: (input) => request("PUT", "/account", input),
  requestEmailChange: (email) => request("POST", "/account/email", { email }),
  confirmEmailChange: (code) => request("PUT", "/account/email", { code }),

  overview: () => request("GET", "/overview"),
  metrics: (range) => request("GET", `/metrics?${query({ range })}`),

  users: (params) => request("GET", `/users?${query(params)}`),
  user: (userId) => request("GET", `/users/${id(userId)}`),
  createUser: (input) => request("POST", "/users", input),
  updateUser: (userId, input) => request("PUT", `/users/${id(userId)}`, input),
  banUser: (userId, reason, expiresAt) => request("PUT", `/users/${id(userId)}/ban`, { reason, expiresAt }),
  unbanUser: (userId) => request("DELETE", `/users/${id(userId)}/ban`),
  sessions: (userId) => request("GET", `/users/${id(userId)}/sessions`),
  revokeSession: (userId, sessionId) => request("DELETE", `/users/${id(userId)}/sessions/${id(sessionId)}`),
  revokeAllSessions: (userId) => request("DELETE", `/users/${id(userId)}/sessions`),

  providers: () => request("GET", "/email/providers"),
  saveProvider: (providerId, input) =>
    providerId ? request("PUT", `/email/providers/${id(providerId)}`, input) : request("POST", "/email/providers", input),
  deleteProvider: (providerId) => request("DELETE", `/email/providers/${id(providerId)}`),
  reorderProviders: (ids) => request("PUT", "/email/providers/order", { ids }),
  testProvider: (providerId, to) => request("POST", `/email/providers/${id(providerId)}/test`, { to }),
  emailMessages: (page) => request("GET", `/email/messages?${query({ page })}`),

  google: () => request("GET", "/settings/google"),
  saveGoogle: (input) => request("PUT", "/settings/google", input),
  appConfig: () => request("GET", "/settings/app"),
  saveAppConfig: (input) => request("PUT", "/settings/app", input),
  metricsSettings: () => request("GET", "/settings/metrics"),
  saveMetricsSettings: (accountId, token) => request("PUT", "/settings/metrics", { accountId, token }),

  auditLog: (params) => {
    // The filter is a date in the admin's own time zone.
    const from = params.from && new Date(`${params.from}T00:00`).toISOString();
    return request("GET", `/audit-log?${query({ ...params, from })}`);
  },
};
