import { sql } from "drizzle-orm";
import { index, integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";

const now = sql`(cast(unixepoch('subsecond') * 1000 as integer))`;
const timestamp = (name: string) => integer(name, { mode: "timestamp_ms" });
const createdAt = () => timestamp("created_at").default(now).notNull();
const updatedAt = () => timestamp("updated_at").default(now).$onUpdate(() => new Date()).notNull();

// Better Auth 1.7 tables. Field names must match the library, including its admin and username plugins.
export const user = sqliteTable(
  "user",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    email: text("email").notNull().unique(),
    emailVerified: integer("email_verified", { mode: "boolean" }).default(false).notNull(),
    image: text("image"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    role: text("role"),
    banned: integer("banned", { mode: "boolean" }).default(false),
    banReason: text("ban_reason"),
    banExpires: timestamp("ban_expires"),
    username: text("username").unique(),
    displayUsername: text("display_username"),
    mustChangePassword: integer("must_change_password", { mode: "boolean" }).default(false).notNull(),
  },
  (table) => [index("user_created_at_idx").on(table.createdAt)],
);

export const session = sqliteTable(
  "session",
  {
    id: text("id").primaryKey(),
    expiresAt: timestamp("expires_at").notNull(),
    token: text("token").notNull().unique(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    impersonatedBy: text("impersonated_by"),
  },
  (table) => [index("session_user_id_idx").on(table.userId)],
);

export const account = sqliteTable(
  "account",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at"),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at"),
    scope: text("scope"),
    password: text("password"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [index("account_user_id_idx").on(table.userId)],
);

export const verification = sqliteTable(
  "verification",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: timestamp("expires_at").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [index("verification_identifier_idx").on(table.identifier)],
);

/** Attempts on sensitive endpoints. See platform/strict-rate-limit.ts. */
export const rateLimit = sqliteTable("rate_limit", {
  key: text("key").primaryKey(),
  count: integer("count").notNull(),
  expiresAt: timestamp("expires_at").notNull(),
});

/** Runtime settings by module, stored as JSON. Secret values inside are encrypted. */
export const setting = sqliteTable("setting", {
  key: text("key").primaryKey(),
  value: text("value", { mode: "json" }).notNull(),
  updatedAt: updatedAt(),
});

export const emailProvider = sqliteTable("email_provider", {
  id: text("id").primaryKey(),
  type: text("type", { enum: ["resend", "smtp"] }).notNull(),
  name: text("name").notNull(),
  position: integer("position").notNull(),
  enabled: integer("enabled", { mode: "boolean" }).default(true).notNull(),
  fromName: text("from_name").notNull(),
  fromAddress: text("from_address").notNull(),
  host: text("host"),
  port: integer("port"),
  username: text("username"),
  encryptedCredential: text("encrypted_credential").notNull(),
  dailyLimit: integer("daily_limit"),
  monthlyLimit: integer("monthly_limit"),
  health: text("health", { enum: ["healthy", "quota_exhausted", "cooling_down", "needs_attention"] }).default("healthy").notNull(),
  healthDetail: text("health_detail"),
  resumesAt: timestamp("resumes_at"),
  failureCount: integer("failure_count").default(0).notNull(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/** Emails reserved per provider. `period` is a UTC day (2026-12-28) or month (2026-12). */
export const emailUsage = sqliteTable(
  "email_usage",
  {
    providerId: text("provider_id").notNull().references(() => emailProvider.id, { onDelete: "cascade" }),
    period: text("period").notNull(),
    count: integer("count").default(0).notNull(),
  },
  (table) => [primaryKey({ columns: [table.providerId, table.period] })],
);

/** Delivery history. Never stores the body or the one-time code. */
export const emailMessage = sqliteTable(
  "email_message",
  {
    id: text("id").primaryKey(),
    recipient: text("recipient").notNull(),
    kind: text("kind", { enum: ["verification", "password_reset", "email_change", "test"] }).notNull(),
    status: text("status", { enum: ["queued", "sending", "sent", "failed"] }).default("queued").notNull(),
    leaseExpiresAt: timestamp("lease_expires_at"),
    expiresAt: timestamp("expires_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [index("email_message_created_at_idx").on(table.createdAt), index("email_message_status_idx").on(table.status)],
);

export const emailAttempt = sqliteTable(
  "email_attempt",
  {
    id: text("id").primaryKey(),
    messageId: text("message_id").notNull().references(() => emailMessage.id, { onDelete: "cascade" }),
    providerId: text("provider_id").references(() => emailProvider.id, { onDelete: "set null" }),
    /** Copied, so history stays readable after the provider is deleted. */
    providerName: text("provider_name").notNull(),
    outcome: text("outcome", {
      enum: ["sent", "quota_exhausted", "rate_limited", "auth_failed", "recipient_rejected", "unavailable", "unknown"],
    }).notNull(),
    detail: text("detail"),
    createdAt: createdAt(),
  },
  (table) => [index("email_attempt_message_id_idx").on(table.messageId)],
);

/** Admin actions. The actor has no foreign key, so entries outlive a deleted account. */
export const auditLog = sqliteTable(
  "audit_log",
  {
    id: text("id").primaryKey(),
    actorId: text("actor_id").notNull(),
    actorName: text("actor_name").notNull(),
    action: text("action").notNull(),
    target: text("target").notNull(),
    outcome: text("outcome", { enum: ["pending", "success", "failed"] }).notNull(),
    ipAddress: text("ip_address"),
    requestId: text("request_id").notNull(),
    createdAt: createdAt(),
  },
  (table) => [index("audit_log_created_at_idx").on(table.createdAt), index("audit_log_action_idx").on(table.action)],
);
