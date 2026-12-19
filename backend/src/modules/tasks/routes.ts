import { Router } from 'express';
import { pool, inTransaction } from '../../db/pool';
import { allow, authenticate } from '../../middleware/auth';
import { ApiError } from '../../shared/errors';
import { pagination, paged } from '../../shared/pagination';
import {
  createTaskSchema,
  reassignTaskSchema,
  cancelTaskSchema,
  rejectTaskSchema,
  completeTaskSchema,
} from './validation';
import { validateTransition } from './state-machine';
import {
  isCoordinatorAssignedToSchool,
  createTaskHistoryEntry,
  createAuditLogEntry,
} from './helpers';

export const taskRouter = Router();

// Apply authentication to all routes
taskRouter.use(authenticate);

// ===== ADMIN ROUTES =====

// POST /admin/tasks - Create new task
taskRouter.post('/admin/tasks', allow('ADMIN'), async (req, res, next) => {
  try {
    const data = createTaskSchema.parse(req.body);
    
    // Validate deadline is in future
    if (new Date(data.task_deadline) <= new Date()) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'Task deadline must be in the future.');
    }
    
    const result = await inTransaction(async (client) => {
      // Validate coordinator exists and has correct role
      const coordinatorCheck = await client.query(
        'SELECT user_id, role, is_active FROM users WHERE user_id = $1',
        [data.assigned_coordinator_id]
      );
      
      if (!coordinatorCheck.rowCount) {
        throw new ApiError(404, 'NOT_FOUND', 'Coordinator user not found.');
      }
      
      const coordinator = coordinatorCheck.rows[0];
      if (coordinator.role !== 'FIELD_COORDINATOR') {
        throw new ApiError(400, 'INVALID_ROLE', 'User is not a Field Coordinator.');
      }
      
      if (!coordinator.is_active) {
        throw new ApiError(400, 'INACTIVE_USER', 'Coordinator account is inactive.');
      }
      
      // If school_id provided, validate coordinator assignment
      if (data.school_id) {
        const schoolCheck = await client.query(
          'SELECT school_id, school_name FROM schools WHERE school_id = $1',
          [data.school_id]
        );
        
        if (!schoolCheck.rowCount) {
          throw new ApiError(404, 'NOT_FOUND', 'School not found.');
        }
        
        const isAssigned = await isCoordinatorAssignedToSchool(
          client,
          data.assigned_coordinator_id,
          data.school_id
        );
        
        if (!isAssigned) {
          throw new ApiError(
            400,
            'COORDINATOR_NOT_ASSIGNED_TO_SCHOOL',
            `Field Coordinator is not assigned to ${schoolCheck.rows[0].school_name}.`
          );
        }
      }
      
      // Insert task
      const taskResult = await client.query(
        `INSERT INTO tasks (
          task_title, task_description, assigned_coordinator_id, created_by,
          task_priority, task_status, task_deadline, assignment_date,
          school_id, org_id, visit_id, visit_location, scheduled_datetime, supporting_instructions
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
        RETURNING *`,
        [
          data.task_title,
          data.task_description,
          data.assigned_coordinator_id,
          req.principal!.userId,
          data.task_priority,
          'Pending',
          data.task_deadline,
          new Date(),
          data.school_id || null,
          data.org_id || null,
          data.visit_id || null,
          data.visit_location || null,
          data.scheduled_datetime || null,
          data.supporting_instructions || null,
        ]
      );
      
      const task = taskResult.rows[0];
      
      // Create history entry
      await createTaskHistoryEntry(client, {
        task_id: task.task_id,
        old_status: null,
        new_status: 'Pending',
        actor_user_id: req.principal!.userId,
        action_type: 'CREATE',
      });
      
      // Create audit log entry
      await createAuditLogEntry(client, {
        entity_type: 'Task',
        entity_id: task.task_id,
        action: 'CREATE',
        performed_by: req.principal!.userId,
        new_value: {
          task_title: task.task_title,
          assigned_coordinator_id: task.assigned_coordinator_id,
          task_priority: task.task_priority,
          task_deadline: task.task_deadline,
        },
      });
      
      return task;
    });
    
    res.status(201).json(result);
  } catch (error) {
    next(error);
  }
});

// GET /admin/tasks - List all tasks with filtering
taskRouter.get('/admin/tasks', allow('ADMIN'), async (req, res, next) => {
  try {
    const { page, pageSize, offset } = pagination(req);
    const { status, coordinator_id, school_id, priority, overdue } = req.query;
    
    // Build WHERE clause dynamically
    const conditions: string[] = [];
    const params: any[] = [];
    let paramIndex = 1;
    
    if (status) {
      conditions.push(`t.task_status = $${paramIndex++}`);
      params.push(status);
    }
    
    if (coordinator_id) {
      conditions.push(`t.assigned_coordinator_id = $${paramIndex++}`);
      params.push(coordinator_id);
    }
    
    if (school_id) {
      conditions.push(`t.school_id = $${paramIndex++}`);
      params.push(school_id);
    }
    
    if (priority) {
      conditions.push(`t.task_priority = $${paramIndex++}`);
      params.push(priority);
    }
    
    if (overdue === 'true') {
      conditions.push(`t.task_deadline < now() AND t.task_status NOT IN ('Completed', 'Cancelled')`);
    }
    
    const whereClause = conditions.length > 0 ? 'WHERE ' + conditions.join(' AND ') : '';
    
    // Fetch tasks with coordinator and school details
    const tasksQuery = `
      SELECT 
        t.*,
        u.full_name as coordinator_full_name,
        u.email as coordinator_email,
        s.school_name,
        s.district as school_district,
        o.org_name,
        (t.task_deadline < now() AND t.task_status NOT IN ('Completed', 'Cancelled')) as is_overdue
      FROM tasks t
      LEFT JOIN users u ON t.assigned_coordinator_id = u.user_id
      LEFT JOIN schools s ON t.school_id = s.school_id
      LEFT JOIN organizations o ON t.org_id = o.org_id
      ${whereClause}
      ORDER BY t.assignment_date DESC
      LIMIT $${paramIndex} OFFSET $${paramIndex + 1}
    `;
    
    params.push(pageSize, offset);
    
    // Count query
    const countQuery = `SELECT COUNT(*) FROM tasks t ${whereClause}`;
    const countParams = params.slice(0, -2); // Remove LIMIT and OFFSET params
    
    const [tasksResult, countResult] = await Promise.all([
      pool.query(tasksQuery, params),
      pool.query(countQuery, countParams),
    ]);
    
    res.json(paged(tasksResult.rows, page, pageSize, countResult.rows[0].count));
  } catch (error) {
    next(error);
  }
});

// GET /admin/tasks/:taskId - Get task details with history
taskRouter.get('/admin/tasks/:taskId', allow('ADMIN'), async (req, res, next) => {
  try {
    const taskResult = await pool.query(
      `SELECT 
        t.*,
        u.full_name as coordinator_full_name,
        u.email as coordinator_email,
        u.phone as coordinator_phone,
        creator.full_name as creator_full_name,
        s.school_name,
        s.district as school_district,
        s.udise_code,
        o.org_name
      FROM tasks t
      LEFT JOIN users u ON t.assigned_coordinator_id = u.user_id
      LEFT JOIN users creator ON t.created_by = creator.user_id
      LEFT JOIN schools s ON t.school_id = s.school_id
      LEFT JOIN organizations o ON t.org_id = o.org_id
      WHERE t.task_id = $1`,
      [req.params.taskId]
    );
    
    if (!taskResult.rowCount) {
      throw new ApiError(404, 'NOT_FOUND', 'Task not found.');
    }
    
    // Fetch history
    const historyResult = await pool.query(
      `SELECT 
        th.*,
        u.full_name as actor_full_name
      FROM task_history th
      LEFT JOIN users u ON th.actor_user_id = u.user_id
      WHERE th.task_id = $1
      ORDER BY th.action_timestamp ASC`,
      [req.params.taskId]
    );
    
    const task = taskResult.rows[0];
    task.history = historyResult.rows;
    
    res.json(task);
  } catch (error) {
    next(error);
  }
});

// PATCH /admin/tasks/:taskId/reassign - Reassign task
taskRouter.patch('/admin/tasks/:taskId/reassign', allow('ADMIN'), async (req, res, next) => {
  try {
    const data = reassignTaskSchema.parse(req.body);
    
    const result = await inTransaction(async (client) => {
      // Fetch current task
      const taskResult = await client.query(
        'SELECT * FROM tasks WHERE task_id = $1 FOR UPDATE',
        [req.params.taskId]
      );
      
      if (!taskResult.rowCount) {
        throw new ApiError(404, 'NOT_FOUND', 'Task not found.');
      }
      
      const task = taskResult.rows[0];
      
      // Validate status allows reassignment
      if (!['Pending', 'Rejected'].includes(task.task_status)) {
        throw new ApiError(
          409,
          'INVALID_STATUS_FOR_REASSIGNMENT',
          'Task can only be reassigned when Pending or Rejected.'
        );
      }
      
      // Validate new coordinator
      const coordinatorCheck = await client.query(
        'SELECT user_id, role, is_active FROM users WHERE user_id = $1',
        [data.new_coordinator_id]
      );
      
      if (!coordinatorCheck.rowCount) {
        throw new ApiError(404, 'NOT_FOUND', 'New coordinator not found.');
      }
      
      const coordinator = coordinatorCheck.rows[0];
      if (coordinator.role !== 'FIELD_COORDINATOR') {
        throw new ApiError(400, 'INVALID_ROLE', 'User is not a Field Coordinator.');
      }
      
      if (!coordinator.is_active) {
        throw new ApiError(400, 'INACTIVE_USER', 'New coordinator account is inactive.');
      }
      
      // If task has school, validate new coordinator assignment
      if (task.school_id) {
        const isAssigned = await isCoordinatorAssignedToSchool(
          client,
          data.new_coordinator_id,
          task.school_id
        );
        
        if (!isAssigned) {
          throw new ApiError(
            400,
            'COORDINATOR_NOT_ASSIGNED_TO_SCHOOL',
            'New coordinator is not assigned to this school.'
          );
        }
      }
      
      // Update task
      const updateResult = await client.query(
        `UPDATE tasks SET
          assigned_coordinator_id = $1,
          task_status = 'Pending',
          reassignment_reason = $2,
          reassigned_by = $3,
          rejection_reason = NULL,
          response_timestamp = NULL,
          version = version + 1
        WHERE task_id = $4
        RETURNING *`,
        [data.new_coordinator_id, data.reassignment_reason, req.principal!.userId, req.params.taskId]
      );
      
      // Create history entry
      await createTaskHistoryEntry(client, {
        task_id: req.params.taskId,
        old_status: task.task_status,
        new_status: 'Pending',
        actor_user_id: req.principal!.userId,
        action_type: 'REASSIGN',
        reason_text: data.reassignment_reason,
      });
      
      // Create audit log entry
      await createAuditLogEntry(client, {
        entity_type: 'Task',
        entity_id: req.params.taskId,
        action: 'REASSIGN',
        performed_by: req.principal!.userId,
        old_value: { assigned_coordinator_id: task.assigned_coordinator_id },
        new_value: {
          assigned_coordinator_id: data.new_coordinator_id,
          reassignment_reason: data.reassignment_reason,
        },
      });
      
      return updateResult.rows[0];
    });
    
    res.json(result);
  } catch (error) {
    next(error);
  }
});

// PATCH /admin/tasks/:taskId/cancel - Cancel task
taskRouter.patch('/admin/tasks/:taskId/cancel', allow('ADMIN'), async (req, res, next) => {
  try {
    const data = cancelTaskSchema.parse(req.body);
    
    const result = await inTransaction(async (client) => {
      // Fetch current task
      const taskResult = await client.query(
        'SELECT * FROM tasks WHERE task_id = $1 FOR UPDATE',
        [req.params.taskId]
      );
      
      if (!taskResult.rowCount) {
        throw new ApiError(404, 'NOT_FOUND', 'Task not found.');
      }
      
      const task = taskResult.rows[0];
      
      // Validate status
      if (['Completed', 'Cancelled'].includes(task.task_status)) {
        throw new ApiError(
          409,
          'ALREADY_FINAL_STATUS',
          'Task is already in a final state and cannot be cancelled.'
        );
      }
      
      // Update task
      const updateResult = await client.query(
        `UPDATE tasks SET
          task_status = 'Cancelled',
          cancellation_reason = $1,
          cancelled_by = $2,
          version = version + 1
        WHERE task_id = $3
        RETURNING *`,
        [data.cancellation_reason, req.principal!.userId, req.params.taskId]
      );
      
      // Create history entry
      await createTaskHistoryEntry(client, {
        task_id: req.params.taskId,
        old_status: task.task_status,
        new_status: 'Cancelled',
        actor_user_id: req.principal!.userId,
        action_type: 'CANCEL',
        reason_text: data.cancellation_reason,
      });
      
      // Create audit log entry
      await createAuditLogEntry(client, {
        entity_type: 'Task',
        entity_id: req.params.taskId,
        action: 'CANCEL',
        performed_by: req.principal!.userId,
        new_value: { cancellation_reason: data.cancellation_reason },
      });
      
      return updateResult.rows[0];
    });
    
    res.json(result);
  } catch (error) {
    next(error);
  }
});

// GET /admin/tasks/:taskId/history - Get task history
taskRouter.get('/admin/tasks/:taskId/history', allow('ADMIN'), async (req, res, next) => {
  try {
    const historyResult = await pool.query(
      `SELECT 
        th.*,
        u.full_name as actor_full_name
      FROM task_history th
      LEFT JOIN users u ON th.actor_user_id = u.user_id
      WHERE th.task_id = $1
      ORDER BY th.action_timestamp ASC`,
      [req.params.taskId]
    );
    
    res.json({ data: historyResult.rows });
  } catch (error) {
    next(error);
  }
});

// ===== FIELD COORDINATOR ROUTES =====

// GET /field-coordinator/tasks - List assigned tasks
taskRouter.get('/field-coordinator/tasks', allow('FIELD_COORDINATOR'), async (req, res, next) => {
  try {
    const { page, pageSize, offset } = pagination(req);
    const { status, priority } = req.query;
    
    // Build WHERE clause
    const conditions: string[] = ['t.assigned_coordinator_id = $1'];
    const params: any[] = [req.principal!.userId];
    let paramIndex = 2;
    
    if (status) {
      conditions.push(`t.task_status = $${paramIndex++}`);
      params.push(status);
    }
    
    if (priority) {
      conditions.push(`t.task_priority = $${paramIndex++}`);
      params.push(priority);
    }
    
    const whereClause = 'WHERE ' + conditions.join(' AND ');
    
    // Fetch tasks
    const tasksQuery = `
      SELECT 
        t.*,
        s.school_name,
        s.district as school_district,
        s.udise_code,
        o.org_name,
        (t.task_deadline < now() AND t.task_status NOT IN ('Completed', 'Cancelled')) as is_overdue
      FROM tasks t
      LEFT JOIN schools s ON t.school_id = s.school_id
      LEFT JOIN organizations o ON t.org_id = o.org_id
      ${whereClause}
      ORDER BY 
        CASE t.task_priority 
          WHEN 'Critical' THEN 1 
          WHEN 'High' THEN 2 
          WHEN 'Medium' THEN 3 
          WHEN 'Low' THEN 4 
        END,
        t.assignment_date DESC
      LIMIT $${paramIndex} OFFSET $${paramIndex + 1}
    `;
    
    params.push(pageSize, offset);
    
    // Count query
    const countQuery = `SELECT COUNT(*) FROM tasks t ${whereClause}`;
    const countParams = params.slice(0, -2);
    
    const [tasksResult, countResult] = await Promise.all([
      pool.query(tasksQuery, params),
      pool.query(countQuery, countParams),
    ]);
    
    res.json(paged(tasksResult.rows, page, pageSize, countResult.rows[0].count));
  } catch (error) {
    next(error);
  }
});

// GET /field-coordinator/tasks/:taskId - Get task details
taskRouter.get('/field-coordinator/tasks/:taskId', allow('FIELD_COORDINATOR'), async (req, res, next) => {
  try {
    const taskResult = await pool.query(
      `SELECT 
        t.*,
        s.school_name,
        s.district as school_district,
        s.udise_code,
        s.address as school_address,
        o.org_name,
        (t.task_deadline < now() AND t.task_status NOT IN ('Completed', 'Cancelled')) as is_overdue
      FROM tasks t
      LEFT JOIN schools s ON t.school_id = s.school_id
      LEFT JOIN organizations o ON t.org_id = o.org_id
      WHERE t.task_id = $1 AND t.assigned_coordinator_id = $2`,
      [req.params.taskId, req.principal!.userId]
    );
    
    if (!taskResult.rowCount) {
      throw new ApiError(403, 'UNAUTHORIZED_TASK_ACCESS', 'Task not found or not assigned to you.');
    }
    
    res.json(taskResult.rows[0]);
  } catch (error) {
    next(error);
  }
});

// PATCH /field-coordinator/tasks/:taskId/accept - Accept task
taskRouter.patch('/field-coordinator/tasks/:taskId/accept', allow('FIELD_COORDINATOR'), async (req, res, next) => {
  try {
    const result = await inTransaction(async (client) => {
      // Fetch and lock task
      const taskResult = await client.query(
        'SELECT * FROM tasks WHERE task_id = $1 FOR UPDATE',
        [req.params.taskId]
      );
      
      if (!taskResult.rowCount) {
        throw new ApiError(404, 'NOT_FOUND', 'Task not found.');
      }
      
      const task = taskResult.rows[0];
      
      // Validate ownership
      if (task.assigned_coordinator_id !== req.principal!.userId) {
        throw new ApiError(403, 'UNAUTHORIZED_TASK_ACCESS', 'This task is not assigned to you.');
      }
      
      // Validate transition
      validateTransition('Pending', 'Accepted', false, true, false);
      
      if (task.task_status !== 'Pending') {
        throw new ApiError(409, 'INVALID_STATUS_TRANSITION', 'Task must be Pending to accept.');
      }
      
      // Update task
      const updateResult = await client.query(
        `UPDATE tasks SET
          task_status = 'Accepted',
          response_timestamp = now(),
          version = version + 1
        WHERE task_id = $1
        RETURNING *`,
        [req.params.taskId]
      );
      
      // Create history entry
      await createTaskHistoryEntry(client, {
        task_id: req.params.taskId,
        old_status: 'Pending',
        new_status: 'Accepted',
        actor_user_id: req.principal!.userId,
        action_type: 'ACCEPT',
      });
      
      // Create audit log entry
      await createAuditLogEntry(client, {
        entity_type: 'Task',
        entity_id: req.params.taskId,
        action: 'ACCEPT',
        performed_by: req.principal!.userId,
      });
      
      return updateResult.rows[0];
    });
    
    res.json(result);
  } catch (error) {
    next(error);
  }
});

// PATCH /field-coordinator/tasks/:taskId/reject - Reject task
taskRouter.patch('/field-coordinator/tasks/:taskId/reject', allow('FIELD_COORDINATOR'), async (req, res, next) => {
  try {
    const data = rejectTaskSchema.parse(req.body);
    
    const result = await inTransaction(async (client) => {
      // Fetch and lock task
      const taskResult = await client.query(
        'SELECT * FROM tasks WHERE task_id = $1 FOR UPDATE',
        [req.params.taskId]
      );
      
      if (!taskResult.rowCount) {
        throw new ApiError(404, 'NOT_FOUND', 'Task not found.');
      }
      
      const task = taskResult.rows[0];
      
      // Validate ownership
      if (task.assigned_coordinator_id !== req.principal!.userId) {
        throw new ApiError(403, 'UNAUTHORIZED_TASK_ACCESS', 'This task is not assigned to you.');
      }
      
      // Validate transition
      validateTransition('Pending', 'Rejected', false, true, true);
      
      if (task.task_status !== 'Pending') {
        throw new ApiError(409, 'INVALID_STATUS_TRANSITION', 'Task must be Pending to reject.');
      }
      
      // Update task
      const updateResult = await client.query(
        `UPDATE tasks SET
          task_status = 'Rejected',
          rejection_reason = $1,
          response_timestamp = now(),
          version = version + 1
        WHERE task_id = $2
        RETURNING *`,
        [data.rejection_reason, req.params.taskId]
      );
      
      // Create history entry
      await createTaskHistoryEntry(client, {
        task_id: req.params.taskId,
        old_status: 'Pending',
        new_status: 'Rejected',
        actor_user_id: req.principal!.userId,
        action_type: 'REJECT',
        reason_text: data.rejection_reason,
      });
      
      // Create audit log entry
      await createAuditLogEntry(client, {
        entity_type: 'Task',
        entity_id: req.params.taskId,
        action: 'REJECT',
        performed_by: req.principal!.userId,
        new_value: { rejection_reason: data.rejection_reason },
      });
      
      return updateResult.rows[0];
    });
    
    res.json(result);
  } catch (error) {
    next(error);
  }
});

// PATCH /field-coordinator/tasks/:taskId/start - Start task
taskRouter.patch('/field-coordinator/tasks/:taskId/start', allow('FIELD_COORDINATOR'), async (req, res, next) => {
  try {
    const result = await inTransaction(async (client) => {
      // Fetch and lock task
      const taskResult = await client.query(
        'SELECT * FROM tasks WHERE task_id = $1 FOR UPDATE',
        [req.params.taskId]
      );
      
      if (!taskResult.rowCount) {
        throw new ApiError(404, 'NOT_FOUND', 'Task not found.');
      }
      
      const task = taskResult.rows[0];
      
      // Validate ownership
      if (task.assigned_coordinator_id !== req.principal!.userId) {
        throw new ApiError(403, 'UNAUTHORIZED_TASK_ACCESS', 'This task is not assigned to you.');
      }
      
      // Validate transition
      validateTransition('Accepted', 'In_Progress', false, true, false);
      
      if (task.task_status !== 'Accepted') {
        throw new ApiError(409, 'INVALID_STATUS_TRANSITION', 'Task must be Accepted to start.');
      }
      
      // Update task
      const updateResult = await client.query(
        `UPDATE tasks SET
          task_status = 'In_Progress',
          version = version + 1
        WHERE task_id = $1
        RETURNING *`,
        [req.params.taskId]
      );
      
      // Create history entry
      await createTaskHistoryEntry(client, {
        task_id: req.params.taskId,
        old_status: 'Accepted',
        new_status: 'In_Progress',
        actor_user_id: req.principal!.userId,
        action_type: 'START',
      });
      
      // Create audit log entry
      await createAuditLogEntry(client, {
        entity_type: 'Task',
        entity_id: req.params.taskId,
        action: 'START',
        performed_by: req.principal!.userId,
      });
      
      return updateResult.rows[0];
    });
    
    res.json(result);
  } catch (error) {
    next(error);
  }
});

// PATCH /field-coordinator/tasks/:taskId/complete - Complete task
taskRouter.patch('/field-coordinator/tasks/:taskId/complete', allow('FIELD_COORDINATOR'), async (req, res, next) => {
  try {
    const data = completeTaskSchema.parse(req.body);
    
    const result = await inTransaction(async (client) => {
      // Fetch and lock task
      const taskResult = await client.query(
        'SELECT * FROM tasks WHERE task_id = $1 FOR UPDATE',
        [req.params.taskId]
      );
      
      if (!taskResult.rowCount) {
        throw new ApiError(404, 'NOT_FOUND', 'Task not found.');
      }
      
      const task = taskResult.rows[0];
      
      // Validate ownership
      if (task.assigned_coordinator_id !== req.principal!.userId) {
        throw new ApiError(403, 'UNAUTHORIZED_TASK_ACCESS', 'This task is not assigned to you.');
      }
      
      // Validate transition
      validateTransition('In_Progress', 'Completed', false, true, false);
      
      if (task.task_status !== 'In_Progress') {
        throw new ApiError(409, 'INVALID_STATUS_TRANSITION', 'Task must be In Progress to complete.');
      }
      
      // Update task
      const updateResult = await client.query(
        `UPDATE tasks SET
          task_status = 'Completed',
          completion_notes = $1,
          completed_at = now(),
          version = version + 1
        WHERE task_id = $2
        RETURNING *`,
        [data.completion_notes || null, req.params.taskId]
      );
      
      // Create history entry
      await createTaskHistoryEntry(client, {
        task_id: req.params.taskId,
        old_status: 'In_Progress',
        new_status: 'Completed',
        actor_user_id: req.principal!.userId,
        action_type: 'COMPLETE',
        reason_text: data.completion_notes,
      });
      
      // Create audit log entry
      await createAuditLogEntry(client, {
        entity_type: 'Task',
        entity_id: req.params.taskId,
        action: 'COMPLETE',
        performed_by: req.principal!.userId,
        new_value: data.completion_notes ? { completion_notes: data.completion_notes } : undefined,
      });
      
      return updateResult.rows[0];
    });
    
    res.json(result);
  } catch (error) {
    next(error);
  }
});
