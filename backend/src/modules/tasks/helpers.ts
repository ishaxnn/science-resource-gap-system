import { PoolClient } from 'pg';
import type { TaskStatus } from './state-machine';

export async function isCoordinatorAssignedToSchool(
  client: PoolClient,
  coordinatorUserId: string,
  schoolId: string
): Promise<boolean> {
  const result = await client.query(
    'SELECT 1 FROM field_coordinator_schools WHERE coordinator_user_id = $1 AND school_id = $2',
    [coordinatorUserId, schoolId]
  );
  return result.rows.length > 0;
}

export async function createTaskHistoryEntry(
  client: PoolClient,
  data: {
    task_id: string;
    old_status: TaskStatus | null;
    new_status: TaskStatus;
    actor_user_id: string;
    action_type: string;
    reason_text?: string;
  }
): Promise<void> {
  await client.query(
    `INSERT INTO task_history (task_id, old_status, new_status, actor_user_id, action_type, reason_text)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [
      data.task_id,
      data.old_status,
      data.new_status,
      data.actor_user_id,
      data.action_type,
      data.reason_text || null,
    ]
  );
}

export async function createAuditLogEntry(
  client: PoolClient,
  data: {
    entity_type: string;
    entity_id: string;
    action: string;
    performed_by: string;
    old_value?: Record<string, unknown>;
    new_value?: Record<string, unknown>;
  }
): Promise<void> {
  await client.query(
    `INSERT INTO audit_logs (entity_type, entity_id, action, performed_by, old_value, new_value)
     VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb)`,
    [
      data.entity_type,
      data.entity_id,
      data.action,
      data.performed_by,
      data.old_value ? JSON.stringify(data.old_value) : null,
      data.new_value ? JSON.stringify(data.new_value) : null,
    ]
  );
}
