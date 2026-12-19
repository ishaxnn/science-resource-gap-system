import type { PoolClient } from 'pg';

/** Close due requirements once per transaction after acquiring the shared job lock. */
export async function closeCompletedRequirements(client: Pick<PoolClient, 'query'>, autoCloseDays: number) {
  const lock = await client.query('SELECT pg_try_advisory_xact_lock(774205, 1) AS acquired');
  if (!lock.rows[0]?.acquired) return;

  const due = await client.query(
    `SELECT requirement_id, assigned_org_id
     FROM requirements
     WHERE status = 'COMPLETED'
       AND completed_at <= now() - ($1::text || ' days')::interval
     FOR UPDATE SKIP LOCKED`,
    [autoCloseDays],
  );

  for (const requirement of due.rows) {
    await client.query(
      "UPDATE requirements SET status = 'CLOSED', version = version + 1 WHERE requirement_id = $1",
      [requirement.requirement_id],
    );
    await client.query(
      `INSERT INTO requirement_status_events(requirement_id, old_status, new_status, actor_id)
       VALUES($1, 'COMPLETED', 'CLOSED', NULL)`,
      [requirement.requirement_id],
    );
    await client.query(
      `INSERT INTO interventions(requirement_id, org_id, action_description, status_at_entry, updated_by, comments)
       VALUES($1, $2, 'Automatically closed after confirmation window', 'CLOSED', NULL, 'System generated')`,
      [requirement.requirement_id, requirement.assigned_org_id],
    );
    await client.query(
      `INSERT INTO audit_logs(entity_type, entity_id, action, old_value, new_value)
       VALUES('Requirement', $1, 'AUTO_CLOSE', jsonb_build_object('status', 'COMPLETED'), jsonb_build_object('status', 'CLOSED'))`,
      [requirement.requirement_id],
    );
  }
}
