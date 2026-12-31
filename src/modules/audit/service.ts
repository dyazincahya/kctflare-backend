import { and, count, desc, gte, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import type { Context } from "hono";
import { auditLog } from "../../db/schema";
import type { AppEnv } from "../../platform/env";

export const AUDIT_PAGE_SIZE = 20;

/**
 * Entry for the admin making this request. Run it in the same batch as the change, so neither
 * exists without the other. `target` names what was changed and must never contain a secret.
 */
export const auditEntry = (c: Context<AppEnv>, action: string, target: string) =>
  drizzle(c.env.DB).insert(auditLog).values(entry(c, action, target));

/** Like auditEntry, but writes nothing when the statement right before it in the batch changed no row. */
export function auditIfChanged(c: Context<AppEnv>, action: string, target: string) {
  const { id, actorId, actorName, outcome, ipAddress, requestId } = entry(c, action, target);
  // Drizzle inserts every column here, in the order of the table definition.
  return drizzle(c.env.DB).insert(auditLog).select(sql`
    SELECT ${id}, ${actorId}, ${actorName}, ${action}, ${target}, ${outcome}, ${ipAddress}, ${requestId}, ${Date.now()} WHERE changes() > 0`);
}

function entry(c: Context<AppEnv>, action: string, target: string) {
  const { user } = c.get("auth")!;
  return {
    id: crypto.randomUUID(),
    actorId: user.id,
    actorName: user.username ?? user.name,
    action,
    target,
    outcome: "success" as const,
    ipAddress: c.req.header("cf-connecting-ip") ?? null,
    requestId: c.get("requestId"),
  };
}

export interface AuditFilter {
  /** Part of the actor's name. */
  actor: string;
  /** Start of the action, such as "user." */
  action: string;
  from?: Date;
  page: number;
}

export async function listAudit(d1: D1Database, { actor, action, from, page }: AuditFilter) {
  const db = drizzle(d1);
  const filter = and(
    // instr instead of LIKE: "%" and "_" from the user stay ordinary characters.
    actor ? sql`instr(lower(${auditLog.actorName}), ${actor.toLowerCase()}) > 0` : undefined,
    action ? sql`instr(${auditLog.action}, ${action}) = 1` : undefined,
    from ? gte(auditLog.createdAt, from) : undefined,
  );
  const [rows, [total]] = await db.batch([
    db
      .select()
      .from(auditLog)
      .where(filter)
      .orderBy(desc(auditLog.createdAt), desc(auditLog.id))
      .limit(AUDIT_PAGE_SIZE)
      .offset((page - 1) * AUDIT_PAGE_SIZE),
    db.select({ value: count() }).from(auditLog).where(filter),
  ]);
  return {
    items: rows.map((row) => ({
      id: row.id,
      actor: row.actorName,
      action: row.action,
      target: row.target,
      at: row.createdAt.toISOString(),
      ipAddress: row.ipAddress ?? "",
      requestId: row.requestId,
    })),
    total: total!.value,
  };
}
