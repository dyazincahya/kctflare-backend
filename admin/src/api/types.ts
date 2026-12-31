export type Role = "admin" | "user";
export type UserStatus = "active" | "unverified" | "banned";

export interface Admin {
  id: string;
  name: string;
  username: string;
  email: string;
  emailIsPlaceholder: boolean;
  mustChangePassword: boolean;
}

export interface User {
  id: string;
  name: string;
  email: string;
  role: Role;
  status: UserStatus;
  loginMethods: ("email" | "google")[];
  createdAt: string;
  banReason?: string;
  banExpiresAt?: string;
}

export interface UserSession {
  id: string;
  client: string;
  ipAddress: string;
  createdAt: string;
  expiresAt: string;
  current: boolean;
}

export type ProviderHealth = "healthy" | "quota_exhausted" | "cooling_down" | "needs_attention";

export interface EmailProviderInput {
  type: "resend" | "smtp";
  name: string;
  fromName: string;
  fromAddress: string;
  enabled: boolean;
  dailyLimit: number | null;
  monthlyLimit: number | null;
  host: string;
  port: number;
  username: string;
  /** Write-only. Empty keeps the stored credential. */
  credential: string;
}

export interface EmailProvider extends Omit<EmailProviderInput, "credential"> {
  id: string;
  sentToday: number;
  sentThisMonth: number;
  health: ProviderHealth;
  healthDetail?: string;
  resumesAt?: string;
}

export interface EmailMessage {
  id: string;
  to: string;
  kind: "verification" | "password_reset" | "email_change" | "test";
  status: "queued" | "sent" | "failed";
  createdAt: string;
  attempts: { provider: string; ok: boolean; detail: string; at: string }[];
}

export interface GoogleSettings {
  enabled: boolean;
  webClientId: string;
  androidClientId: string;
  iosClientId: string;
}

export interface PlatformConfig {
  minimumVersion: string;
  latestVersion: string;
  storeUrl: string;
}

export interface AppConfig {
  maintenance: { enabled: boolean; message: string };
  android: PlatformConfig;
  ios: PlatformConfig;
}

export interface MetricsSettings {
  accountId: string;
  hasToken: boolean;
}

export type MetricsRange = "24h" | "7d" | "30d";

export interface Metrics {
  buckets: { label: string; ok: number; failed: number }[];
  p95LatencyMs: number;
  failingEndpoints: { method: string; route: string; failed: number; total: number }[];
}

export interface Overview {
  userCount: number;
  newUsersThisWeek: number;
  failedEmails: number;
  providers: Pick<EmailProvider, "id" | "name" | "enabled" | "health" | "healthDetail">[];
  googleEnabled: boolean;
  maintenanceEnabled: boolean;
  metricsConfigured: boolean;
}

export interface AuditEntry {
  id: string;
  actor: string;
  action: string;
  target: string;
  at: string;
  ipAddress: string;
  requestId: string;
}

export interface Page<T> {
  items: T[];
  total: number;
}

export interface UserQuery {
  search: string;
  role: Role | "";
  status: UserStatus | "";
  page: number;
}

export interface AuditQuery {
  actor: string;
  action: string;
  from: string;
  page: number;
}

export const PAGE_SIZE = 20;

export class ApiError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly requestId?: string,
  ) {
    super(message);
  }
}

export interface AdminApi {
  me(): Promise<Admin | null>;
  signIn(username: string, password: string): Promise<Admin>;
  signOut(): Promise<void>;
  changePassword(currentPassword: string, newPassword: string): Promise<void>;
  updateAccount(input: Pick<Admin, "name" | "username">): Promise<Admin>;
  /** Sends a code to the new address. The email changes once that code is confirmed. */
  requestEmailChange(email: string): Promise<void>;
  confirmEmailChange(code: string): Promise<Admin>;

  overview(): Promise<Overview>;
  metrics(range: MetricsRange): Promise<Metrics>;

  users(query: UserQuery): Promise<Page<User>>;
  user(id: string): Promise<User>;
  createUser(input: Pick<User, "name" | "email" | "role"> & { password: string }): Promise<User>;
  updateUser(id: string, input: Pick<User, "name" | "role">): Promise<User>;
  banUser(id: string, reason: string, expiresAt: string | null): Promise<User>;
  unbanUser(id: string): Promise<User>;
  sessions(userId: string): Promise<UserSession[]>;
  revokeSession(userId: string, sessionId: string): Promise<void>;
  revokeAllSessions(userId: string): Promise<void>;

  providers(): Promise<EmailProvider[]>;
  saveProvider(id: string | null, input: EmailProviderInput): Promise<EmailProvider>;
  deleteProvider(id: string): Promise<void>;
  reorderProviders(ids: string[]): Promise<void>;
  testProvider(id: string, to: string): Promise<void>;
  emailMessages(page: number): Promise<Page<EmailMessage>>;

  google(): Promise<GoogleSettings>;
  saveGoogle(input: GoogleSettings): Promise<GoogleSettings>;
  appConfig(): Promise<AppConfig>;
  saveAppConfig(input: AppConfig): Promise<AppConfig>;
  metricsSettings(): Promise<MetricsSettings>;
  saveMetricsSettings(accountId: string, token: string): Promise<MetricsSettings>;

  auditLog(query: AuditQuery): Promise<Page<AuditEntry>>;
}
