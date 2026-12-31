import {
  ApiError, PAGE_SIZE,
  type Admin, type AdminApi, type AppConfig, type AuditEntry, type EmailMessage, type EmailProvider,
  type GoogleSettings, type Metrics, type MetricsSettings, type User, type UserSession,
} from "./types";

// In-memory sample data for UI development. Append ?mock=empty, ?mock=error or ?mock=loading to a URL to preview states.
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
const ahead = (ms: number) => new Date(Date.now() + ms).toISOString();
const state = () => new URLSearchParams(location.search).get("mock");
const clone = <T>(value: T): T => (value === undefined ? value : (JSON.parse(JSON.stringify(value)) as T));

async function read<T>(value: () => T, empty?: T): Promise<T> {
  if (state() === "loading") return new Promise(() => {});
  await new Promise((resolve) => setTimeout(resolve, 200));
  if (state() === "error") throw new ApiError("INTERNAL", "Database tidak dapat dihubungi.", "req_contoh");
  return clone(state() === "empty" && empty !== undefined ? empty : value());
}
async function write<T>(action: () => T): Promise<T> {
  await new Promise((resolve) => setTimeout(resolve, 300));
  return clone(action());
}

const SESSION_KEY = "kct-admin-sample";
const stored = sessionStorage.getItem(SESSION_KEY);
let admin: Admin & { password: string } = {
  id: "u1", name: "Admin", username: "admin", email: "admin@kctflare.invalid",
  emailIsPlaceholder: true, mustChangePassword: true, password: "admin123",
};
let signedIn = false;
let pendingEmail = "";
if (stored) ({ admin, signedIn } = JSON.parse(stored) as { admin: typeof admin; signedIn: boolean });
const persist = () => sessionStorage.setItem(SESSION_KEY, JSON.stringify({ admin, signedIn }));
const publicAdmin = (): Admin => {
  const { password: _, ...rest } = admin;
  return rest;
};

const users: User[] = [
  { id: "u1", name: "Admin", email: admin.email, role: "admin", status: "active", loginMethods: ["email"], createdAt: ago(30 * DAY) },
  ...Array.from({ length: 27 }, (_, index): User => {
    const number = index + 1;
    const status = number % 9 === 0 ? "banned" : number % 5 === 0 ? "unverified" : "active";
    return {
      id: `u${number + 1}`,
      name: `Pengguna Contoh ${number}`,
      email: `contoh${number}@example.com`,
      role: "user",
      status,
      loginMethods: number % 4 === 0 ? ["google"] : number % 7 === 0 ? ["email", "google"] : ["email"],
      createdAt: ago(number * 19 * HOUR),
      ...(status === "banned" && { banReason: "Contoh alasan blokir" }),
    };
  }),
];
const sessions = new Map<string, UserSession[]>();
const sessionsOf = (userId: string) => {
  if (!sessions.has(userId)) {
    const banned = users.find((user) => user.id === userId)?.status !== "active";
    sessions.set(userId, banned ? [] : [
      { id: "s1", client: userId === "u1" ? "Edge di Windows" : "Aplikasi Android", ipAddress: "192.0.2.10", createdAt: ago(5 * HOUR), expiresAt: ahead(6 * DAY), current: userId === "u1" },
      { id: "s2", client: "Aplikasi iOS", ipAddress: "192.0.2.24", createdAt: ago(3 * DAY), expiresAt: ahead(4 * DAY), current: false },
    ]);
  }
  return sessions.get(userId)!;
};
const findUser = (id: string) => {
  const user = users.find((item) => item.id === id);
  if (!user) throw new ApiError("NOT_FOUND", "Pengguna tidak ditemukan.");
  return user;
};
const assertNotLastAdmin = (user: User) => {
  if (user.role === "admin" && users.filter((item) => item.role === "admin" && item.status === "active").length === 1)
    throw new ApiError("LAST_ADMIN", "Ini admin aktif terakhir. Jadikan pengguna lain admin terlebih dahulu.");
};

let providers: EmailProvider[] = [
  { id: "p1", type: "resend", name: "Resend utama", fromName: "KCT", fromAddress: "noreply@example.com", enabled: true, dailyLimit: 100, monthlyLimit: 3000, host: "", port: 465, username: "", sentToday: 100, sentThisMonth: 1840, health: "quota_exhausted", healthDetail: "Kuota harian habis", resumesAt: new Date(new Date().setUTCHours(24, 0, 0, 0)).toISOString() },
  { id: "p2", type: "smtp", name: "SMTP kantor", fromName: "KCT", fromAddress: "noreply@example.com", enabled: true, dailyLimit: 500, monthlyLimit: null, host: "smtp.example.com", port: 465, username: "noreply@example.com", sentToday: 37, sentThisMonth: 212, health: "healthy" },
  { id: "p3", type: "smtp", name: "SMTP cadangan", fromName: "KCT", fromAddress: "noreply@example.com", enabled: true, dailyLimit: null, monthlyLimit: null, host: "mail.example.net", port: 587, username: "noreply", sentToday: 0, sentThisMonth: 4, health: "needs_attention", healthDetail: "Username atau password ditolak server" },
];
const messages: EmailMessage[] = Array.from({ length: 24 }, (_, index) => {
  const at = ago((index + 1) * 40 * 60_000);
  const failed = index % 8 === 3;
  const failover = index % 3 === 0;
  return {
    id: `m${index}`,
    to: `contoh${index + 1}@example.com`,
    kind: index % 4 === 1 ? "password_reset" : "verification",
    status: failed ? "failed" : "sent",
    createdAt: at,
    attempts: failed
      ? [{ provider: "SMTP kantor", ok: false, detail: "Alamat penerima ditolak", at }]
      : [
          ...(failover ? [{ provider: "Resend utama", ok: false, detail: "Kuota harian habis", at }] : []),
          { provider: failover ? "SMTP kantor" : "Resend utama", ok: true, detail: "Terkirim", at },
        ],
  };
});

let google: GoogleSettings = { enabled: false, webClientId: "", androidClientId: "", iosClientId: "" };
let appConfig: AppConfig = {
  maintenance: { enabled: false, message: "Aplikasi sedang dalam pemeliharaan." },
  android: { minimumVersion: "1.0.0", latestVersion: "1.0.0", storeUrl: "" },
  ios: { minimumVersion: "1.0.0", latestVersion: "1.0.0", storeUrl: "" },
};
let metricsSettings: MetricsSettings = { accountId: "contoh-account-id", hasToken: true };

const audit: AuditEntry[] = [
  ["email_provider.update", "SMTP kantor"], ["user.ban", "contoh9@example.com"], ["user.sessions.revoke", "contoh9@example.com"],
  ["app_config.update", "android"], ["user.role.update", "contoh3@example.com"], ["email_provider.create", "Resend utama"],
  ["account.password.update", "admin"],
].map(([action, target], index) => ({
  id: `a${index}`, actor: "admin", action: action!, target: target!, at: ago((index * 7 + 2) * HOUR), ipAddress: "192.0.2.10", requestId: `req_contoh_${index + 1}`,
}));
const record = (action: string, target: string) =>
  audit.unshift({ id: crypto.randomUUID(), actor: admin.username, action, target, at: ago(0), ipAddress: "192.0.2.10", requestId: `req_contoh_${audit.length + 1}` });

function metrics(range: "24h" | "7d" | "30d"): Metrics {
  const count = { "24h": 24, "7d": 7, "30d": 30 }[range];
  const step = range === "24h" ? HOUR : DAY;
  const format = new Intl.DateTimeFormat("id-ID", range === "24h" ? { hour: "2-digit", minute: "2-digit" } : { day: "numeric", month: "short" });
  return {
    buckets: Array.from({ length: count }, (_, index) => {
      const time = Math.floor(Date.now() / step) * step - (count - 1 - index) * step;
      const ok = Math.round((60 + 45 * Math.sin(index / 3)) * (step / HOUR));
      return { label: format.format(time), ok, failed: Math.round(ok * (index % 9 === 4 ? 0.18 : 0.02)) };
    }),
    p95LatencyMs: 182,
    failingEndpoints: [
      { method: "POST", route: "/api/auth/sign-in/email", failed: 41, total: 612 },
      { method: "GET", route: "/api/v1/me", failed: 9, total: 1204 },
      { method: "POST", route: "/api/auth/email-otp/verify-email", failed: 6, total: 88 },
    ],
  };
}

function paginate<T>(items: T[], page: number) {
  return { items: items.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE), total: items.length };
}

export const api: AdminApi = {
  me: async () => (signedIn ? publicAdmin() : null),
  signIn: (username, password) => write(() => {
    if (![admin.username, admin.email].includes(username) || password !== admin.password) throw new ApiError("INVALID_CREDENTIALS", "Username, email, atau password salah.");
    signedIn = true;
    persist();
    return publicAdmin();
  }),
  signOut: () => write(() => { signedIn = false; persist(); }),
  changePassword: (current, next) => write(() => {
    if (current !== admin.password) throw new ApiError("INVALID_CREDENTIALS", "Password saat ini salah.");
    if (next === "admin123") throw new ApiError("DEFAULT_PASSWORD", "Password baru tidak boleh sama dengan password bawaan.");
    admin = { ...admin, password: next, mustChangePassword: false };
    persist();
    record("account.password.update", admin.username);
  }),
  updateAccount: (input) => write(() => {
    admin = { ...admin, ...input };
    users[0]!.name = input.name;
    persist();
    record("account.update", admin.username);
    return publicAdmin();
  }),
  requestEmailChange: (email) => write(() => {
    if (users.some((user) => user.email === email)) throw new ApiError("EMAIL_TAKEN", "Email sudah dipakai akun lain.");
    pendingEmail = email;
  }),
  confirmEmailChange: (code) => write(() => {
    if (code !== "123456") throw new ApiError("INVALID_OTP", "Kode salah. Data contoh memakai kode 123456.");
    admin = { ...admin, email: pendingEmail, emailIsPlaceholder: false };
    users[0]!.email = pendingEmail;
    persist();
    record("account.email.update", pendingEmail);
    return publicAdmin();
  }),

  overview: () => read(() => ({
    userCount: users.length,
    newUsersThisWeek: users.filter((user) => Date.parse(user.createdAt) > Date.now() - 7 * DAY).length,
    failedEmails: messages.filter((message) => message.status === "failed").length,
    providers,
    googleEnabled: google.enabled,
    maintenanceEnabled: appConfig.maintenance.enabled,
    metricsConfigured: metricsSettings.hasToken,
  }), { userCount: 1, newUsersThisWeek: 0, failedEmails: 0, providers: [], googleEnabled: false, maintenanceEnabled: false, metricsConfigured: false }),
  metrics: (range) => read(() => metrics(range)),

  users: ({ search, role, status, page }) => read(() => {
    const term = search.trim().toLowerCase();
    return paginate(users.filter((user) =>
      (!term || user.name.toLowerCase().includes(term) || user.email.toLowerCase().includes(term)) &&
      (!role || user.role === role) && (!status || user.status === status)), page);
  }, { items: [], total: 0 }),
  user: (id) => read(() => findUser(id)),
  createUser: ({ password: _, ...input }) => write(() => {
    if (users.some((user) => user.email === input.email)) throw new ApiError("EMAIL_TAKEN", "Email ini sudah dipakai.");
    const user: User = { ...input, id: crypto.randomUUID(), status: "active", loginMethods: ["email"], createdAt: ago(0) };
    users.unshift(user);
    record("user.create", user.email);
    return user;
  }),
  updateUser: (id, input) => write(() => {
    const user = findUser(id);
    if (input.role === "user") assertNotLastAdmin(user);
    record("user.update", user.email);
    return Object.assign(user, input);
  }),
  banUser: (id, banReason, expiresAt) => write(() => {
    const user = findUser(id);
    assertNotLastAdmin(user);
    sessions.set(id, []);
    record("user.ban", user.email);
    return Object.assign(user, { status: "banned" as const, banReason, banExpiresAt: expiresAt ?? undefined });
  }),
  unbanUser: (id) => write(() => {
    const user = findUser(id);
    record("user.unban", user.email);
    return Object.assign(user, { status: "active" as const, banReason: undefined, banExpiresAt: undefined });
  }),
  sessions: (userId) => read(() => sessionsOf(userId), []),
  revokeSession: (userId, sessionId) => write(() => {
    sessions.set(userId, sessionsOf(userId).filter((session) => session.id !== sessionId));
    record("user.session.revoke", findUser(userId).email);
  }),
  revokeAllSessions: (userId) => write(() => {
    sessions.set(userId, sessionsOf(userId).filter((session) => session.current));
    record("user.sessions.revoke", findUser(userId).email);
  }),

  providers: () => read(() => providers, []),
  saveProvider: (id, { credential, ...input }) => write(() => {
    const existing = providers.find((provider) => provider.id === id);
    record(existing ? "email_provider.update" : "email_provider.create", input.name);
    if (existing) return Object.assign(existing, input, credential ? { health: "healthy", healthDetail: undefined } : {});
    const provider: EmailProvider = { ...input, id: crypto.randomUUID(), sentToday: 0, sentThisMonth: 0, health: "healthy" };
    providers.push(provider);
    return provider;
  }),
  deleteProvider: (id) => write(() => {
    record("email_provider.delete", providers.find((provider) => provider.id === id)?.name ?? id);
    providers = providers.filter((provider) => provider.id !== id);
  }),
  reorderProviders: (ids) => write(() => {
    providers.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
    record("email_provider.reorder", providers.map((provider) => provider.name).join(", "));
  }),
  testProvider: (id) => write(() => {
    const provider = providers.find((item) => item.id === id);
    if (provider?.health !== "healthy") throw new ApiError("SEND_FAILED", provider?.healthDetail ?? "Email percobaan gagal dikirim.");
  }),
  emailMessages: (page) => read(() => paginate(messages, page), { items: [], total: 0 }),

  google: () => read(() => google),
  saveGoogle: (input) => write(() => { record("google.update", input.enabled ? "aktif" : "nonaktif"); return (google = input); }),
  appConfig: () => read(() => appConfig),
  saveAppConfig: (input) => write(() => { record("app_config.update", "aplikasi"); return (appConfig = input); }),
  metricsSettings: () => read(() => metricsSettings),
  saveMetricsSettings: (accountId, token) => write(() => {
    record("metrics.update", "kredensial diganti");
    return (metricsSettings = { accountId, hasToken: metricsSettings.hasToken || token !== "" });
  }),

  auditLog: ({ actor, action, from, page }) => read(() => paginate(audit.filter((entry) =>
    (!actor || entry.actor.includes(actor)) && (!action || entry.action.startsWith(action)) && (!from || entry.at >= new Date(`${from}T00:00`).toISOString())), page), { items: [], total: 0 }),
};
