import { sql } from "@/lib/db";

type AuditInput = {
  actorType: "public" | "admin" | "system";
  actorId?: string | null;
  action: string;
  metadata?: Record<string, unknown>;
};

export async function logAudit(input: AuditInput): Promise<void> {
  await sql(
    `INSERT INTO audit_logs (actor_type, actor_id, action, metadata)
     VALUES ($1, $2, $3, $4::jsonb)`,
    [input.actorType, input.actorId ?? null, input.action, JSON.stringify(input.metadata ?? {})]
  );
}
