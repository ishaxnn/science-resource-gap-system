import { z } from 'zod';

export const createTaskSchema = z.object({
  task_title: z.string().min(3).max(200),
  task_description: z.string().min(10).max(2000),
  assigned_coordinator_id: z.string().uuid(),
  task_priority: z.enum(['Low', 'Medium', 'High', 'Critical']),
  task_deadline: z.string().datetime(),
  school_id: z.string().uuid().optional(),
  org_id: z.string().uuid().optional(),
  visit_id: z.string().uuid().optional(),
  visit_location: z.string().optional(),
  scheduled_datetime: z.string().datetime().optional(),
  supporting_instructions: z.string().optional(),
});

export const reassignTaskSchema = z.object({
  new_coordinator_id: z.string().uuid(),
  reassignment_reason: z.string().min(10),
});

export const cancelTaskSchema = z.object({
  cancellation_reason: z.string().min(10),
});

export const rejectTaskSchema = z.object({
  rejection_reason: z.string().min(10).max(1000),
});

export const completeTaskSchema = z.object({
  completion_notes: z.string().max(2000).optional(),
});

export type CreateTaskRequest = z.infer<typeof createTaskSchema>;
export type ReassignTaskRequest = z.infer<typeof reassignTaskSchema>;
export type CancelTaskRequest = z.infer<typeof cancelTaskSchema>;
export type RejectTaskRequest = z.infer<typeof rejectTaskSchema>;
export type CompleteTaskRequest = z.infer<typeof completeTaskSchema>;
