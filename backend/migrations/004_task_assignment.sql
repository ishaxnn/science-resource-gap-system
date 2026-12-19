-- Migration 004: Field Coordinator Task Assignment System
-- Description: Adds task management tables for assigning and tracking field coordinator work

-- Create enum types (idempotent - check existence first)
DO $$ 
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'task_priority') THEN
    CREATE TYPE task_priority AS ENUM ('Low', 'Medium', 'High', 'Critical');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'task_status') THEN
    CREATE TYPE task_status AS ENUM ('Pending', 'Accepted', 'Rejected', 'In_Progress', 'Completed', 'Cancelled');
  END IF;
END $$;

-- Create tasks table
CREATE TABLE IF NOT EXISTS tasks (
  -- Primary identification
  task_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  
  -- Task content
  task_title varchar(200) NOT NULL,
  task_description text NOT NULL,
  
  -- Assignment
  assigned_coordinator_id uuid NOT NULL REFERENCES users(user_id) ON DELETE RESTRICT,
  created_by uuid NOT NULL REFERENCES users(user_id) ON DELETE RESTRICT,
  
  -- Priority and deadline
  task_priority task_priority NOT NULL,
  task_status task_status NOT NULL,
  task_deadline timestamptz NOT NULL,
  
  -- Timestamps
  assignment_date timestamptz NOT NULL,
  response_timestamp timestamptz,
  completed_at timestamptz,
  
  -- Optional associations
  school_id uuid REFERENCES schools(school_id) ON DELETE RESTRICT,
  org_id uuid REFERENCES organizations(org_id) ON DELETE RESTRICT,
  visit_id uuid,
  visit_location text,
  scheduled_datetime timestamptz,
  supporting_instructions text,
  
  -- Reason fields (required in specific states)
  rejection_reason text,
  reassignment_reason text,
  cancellation_reason text,
  completion_notes text,
  
  -- Reassignment tracking
  reassigned_by uuid REFERENCES users(user_id) ON DELETE RESTRICT,
  cancelled_by uuid REFERENCES users(user_id) ON DELETE RESTRICT,
  
  -- Optimistic concurrency
  version integer NOT NULL DEFAULT 1,
  
  -- Standard timestamps
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  
  -- Constraints
  CHECK (task_deadline > assignment_date),
  CHECK (task_status <> 'Rejected' OR rejection_reason IS NOT NULL),
  CHECK (task_status <> 'Cancelled' OR cancellation_reason IS NOT NULL),
  CHECK (LENGTH(TRIM(rejection_reason)) >= 10 OR rejection_reason IS NULL),
  CHECK (LENGTH(TRIM(cancellation_reason)) >= 10 OR cancellation_reason IS NULL),
  CHECK (LENGTH(TRIM(reassignment_reason)) >= 10 OR reassignment_reason IS NULL)
);

-- Create task_history table
CREATE TABLE IF NOT EXISTS task_history (
  -- Primary identification
  history_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id uuid NOT NULL REFERENCES tasks(task_id) ON DELETE RESTRICT,
  
  -- Status transition
  old_status task_status,
  new_status task_status NOT NULL,
  
  -- Actor and metadata
  actor_user_id uuid REFERENCES users(user_id) ON DELETE RESTRICT,
  action_type varchar(50) NOT NULL,
  reason_text text,
  
  -- Timestamp
  action_timestamp timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  
  -- Constraints
  CHECK (action_type IN ('CREATE', 'ACCEPT', 'REJECT', 'START', 'COMPLETE', 'REASSIGN', 'CANCEL'))
);

-- Create indexes (idempotent - only if not exists)
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_indexes WHERE indexname = 'idx_tasks_assigned_coordinator') THEN
    CREATE INDEX idx_tasks_assigned_coordinator ON tasks(assigned_coordinator_id, task_status, assignment_date DESC);
  END IF;
  
  IF NOT EXISTS (SELECT 1 FROM pg_indexes WHERE indexname = 'idx_tasks_overdue') THEN
    CREATE INDEX idx_tasks_overdue ON tasks(task_status, task_deadline) WHERE task_status NOT IN ('Completed', 'Cancelled');
  END IF;
  
  IF NOT EXISTS (SELECT 1 FROM pg_indexes WHERE indexname = 'idx_tasks_school') THEN
    CREATE INDEX idx_tasks_school ON tasks(school_id) WHERE school_id IS NOT NULL;
  END IF;
  
  IF NOT EXISTS (SELECT 1 FROM pg_indexes WHERE indexname = 'idx_task_history_task_time') THEN
    CREATE INDEX idx_task_history_task_time ON task_history(task_id, action_timestamp ASC);
  END IF;
END $$;

-- Add updated_at trigger (idempotent - drop and recreate)
DROP TRIGGER IF EXISTS tasks_updated_at ON tasks;
CREATE TRIGGER tasks_updated_at 
  BEFORE UPDATE ON tasks 
  FOR EACH ROW 
  EXECUTE FUNCTION set_updated_at();

-- Migration complete
