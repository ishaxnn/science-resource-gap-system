# Design Document: Field Coordinator Task Assignment and Acceptance Workflow

## Overview

The Field Coordinator Task Assignment and Acceptance Workflow adds a complete, database-backed task management system to the science-resource-gap-system. This feature enables administrators to create structured work assignments for Field Coordinators, who can then accept, reject, or track these tasks through a defined lifecycle.

### Key Capabilities

- **Task Creation and Assignment**: Admins can create tasks with detailed metadata and assign them to specific Field Coordinators
- **Task Lifecycle Management**: Tasks follow a strict state machine with validated transitions
- **Acceptance/Rejection Workflow**: Field Coordinators can accept or reject assignments with documented reasons
- **Progress Tracking**: Field Coordinators can move tasks through In Progress and Completed states
- **Admin Controls**: Admins can reassign rejected tasks and cancel active tasks with documented reasons
- **Audit Trail**: Complete history of all task actions and status transitions
- **School Integration**: Tasks can be associated with specific schools with validation that coordinators are assigned to those schools
- **Authorization**: Strict role-based access control ensuring users only access their own tasks

### Architecture Principles

1. **Database-First**: All task state is persisted in PostgreSQL with proper constraints
2. **State Machine Enforcement**: Invalid transitions are rejected at the database and API level
3. **Audit Completeness**: Every significant action is logged in both task_history and audit_logs
4. **Transaction Safety**: Multi-step operations use database transactions for atomicity
5. **Authorization by Query**: Access control is enforced through SQL WHERE clauses and ownership validation
6. **Idempotency**: Operations are designed to be safely retried
7. **Existing Pattern Compliance**: Follows the established project conventions for routes, validation, and error handling

---

## Architecture

### System Component Diagram

```mermaid
graph TB
    subgraph "Frontend Layer"
        AdminDash[Admin Task Dashboard]
        CoordDash[Field Coordinator Task Dashboard]
        TaskDetail[Task Detail Page]
    end
    
    subgraph "API Layer"
        AdminRoutes[Admin Task Routes<br/>/admin/tasks/*]
        CoordRoutes[Field Coordinator Routes<br/>/field-coordinator/tasks/*]
        AuthMiddleware[Authentication Middleware]
        AuthzMiddleware[Authorization Middleware]
    end
    
    subgraph "Business Logic"
        Validation[Zod Request Validation]
        StateMachine[State Transition Validator]
        SchoolValidator[School Assignment Validator]
        AuditLogger[Audit Log Writer]
    end
    
    subgraph "Data Layer"
        TasksTable[(tasks)]
        HistoryTable[(task_history)]
        UsersTable[(users)]
        SchoolsTable[(schools)]
        CoordSchoolsTable[(field_coordinator_schools)]
        AuditTable[(audit_logs)]
    end
    
    AdminDash --> AdminRoutes
    CoordDash --> CoordRoutes
    TaskDetail --> AdminRoutes
    TaskDetail --> CoordRoutes
    
    AdminRoutes --> AuthMiddleware
    CoordRoutes --> AuthMiddleware
    AuthMiddleware --> AuthzMiddleware
    AuthzMiddleware --> Validation
    Validation --> StateMachine
    Validation --> SchoolValidator
    StateMachine --> AuditLogger
    SchoolValidator --> CoordSchoolsTable
    
    AuditLogger --> TasksTable
    AuditLogger --> HistoryTable
    AuditLogger --> AuditTable
    
    StateMachine --> TasksTable
    StateMachine --> UsersTable
    StateMachine --> SchoolsTable
```

### Data Flow: Task Assignment Lifecycle

```mermaid
sequenceDiagram
    participant Admin
    participant API as Admin API
    participant DB as PostgreSQL
    participant Coordinator
    participant CoordAPI as Coordinator API
    
    Admin->>API: POST /admin/tasks<br/>{title, coordinator_id, school_id, ...}
    API->>DB: Validate coordinator is FIELD_COORDINATOR
    API->>DB: Validate coordinator assigned to school
    API->>DB: BEGIN TRANSACTION
    API->>DB: INSERT INTO tasks (status='Pending')
    API->>DB: INSERT INTO task_history
    API->>DB: INSERT INTO audit_logs
    API->>DB: COMMIT
    DB-->>API: task_id, created record
    API-->>Admin: 201 Created {task_id, ...}
    
    Coordinator->>CoordAPI: GET /field-coordinator/tasks
    CoordAPI->>DB: SELECT * WHERE assigned_coordinator_id = $user_id
    DB-->>CoordAPI: Task list
    CoordAPI-->>Coordinator: Pending tasks
    
    Coordinator->>CoordAPI: PATCH /tasks/:id/accept
    CoordAPI->>DB: Verify ownership (assigned_coordinator_id = $user_id)
    CoordAPI->>DB: Verify status = 'Pending'
    CoordAPI->>DB: BEGIN TRANSACTION
    CoordAPI->>DB: UPDATE tasks SET status='Accepted'
    CoordAPI->>DB: INSERT INTO task_history
    CoordAPI->>DB: INSERT INTO audit_logs
    CoordAPI->>DB: COMMIT
    DB-->>CoordAPI: Updated task
    CoordAPI-->>Coordinator: 200 OK
    
    Coordinator->>CoordAPI: PATCH /tasks/:id/start
    CoordAPI->>DB: BEGIN TRANSACTION
    CoordAPI->>DB: UPDATE tasks SET status='In_Progress'
    CoordAPI->>DB: INSERT INTO task_history
    CoordAPI->>DB: COMMIT
    CoordAPI-->>Coordinator: 200 OK
    
    Coordinator->>CoordAPI: PATCH /tasks/:id/complete<br/>{completion_notes}
    CoordAPI->>DB: BEGIN TRANSACTION
    CoordAPI->>DB: UPDATE tasks SET status='Completed', completed_at=now()
    CoordAPI->>DB: INSERT INTO task_history
    CoordAPI->>DB: COMMIT
    CoordAPI-->>Coordinator: 200 OK
```

### Integration Points

1. **Users Table**: Tasks reference users.user_id for assignment and creation
2. **Schools Table**: Tasks can optionally reference schools.school_id
3. **field_coordinator_schools Table**: Validates that coordinators are assigned to schools before task assignment
4. **audit_logs Table**: All task actions are logged using existing audit infrastructure
5. **JWT Authentication**: Uses existing authenticate middleware
6. **Role-Based Authorization**: Uses existing allow() middleware

---

## Components and Interfaces

### Backend Components

#### TaskRouter
**Purpose**: Main routing module for task management endpoints

**Interfaces**:
- Exports: `taskRouter: Router`
- Dependencies: 
  - `pool, inTransaction` from `../../db/pool`
  - `authenticate, allow` from `../../middleware/auth`
  - `ApiError` from `../../shared/errors`
  - `pagination, paged` from `../../shared/pagination`
  - Validation schemas from `./validation`
  - State machine functions from `./state-machine`
  - Helper functions from `./helpers`

**Routes Provided**:
- Admin routes: `/admin/tasks/*`
- Field Coordinator routes: `/field-coordinator/tasks/*`

#### StateValidator (state-machine.ts)
**Purpose**: Enforces valid task status transitions

**Interfaces**:
```typescript
type TaskStatus = 'Pending' | 'Accepted' | 'Rejected' | 'In_Progress' | 'Completed' | 'Cancelled';

type TaskTransition = {
  from: TaskStatus;
  to: TaskStatus;
  requiresAdmin?: boolean;
  requiresOwnership?: boolean;
  requiresReason?: boolean;
};

function canTransition(currentStatus: TaskStatus, newStatus: TaskStatus): boolean;
function validateTransition(
  currentStatus: TaskStatus,
  newStatus: TaskStatus,
  isAdmin: boolean,
  isOwner: boolean,
  hasReason: boolean
): void; // throws ApiError on invalid transition
```

#### TaskHelpers (helpers.ts)
**Purpose**: Reusable utility functions for task operations

**Interfaces**:
```typescript
function isCoordinatorAssignedToSchool(
  client: PoolClient,
  coordinatorUserId: string,
  schoolId: string
): Promise<boolean>;

function createTaskHistoryEntry(
  client: PoolClient,
  data: {
    task_id: string;
    old_status: string | null;
    new_status: string;
    actor_user_id: string;
    action_type: string;
    reason_text?: string;
  }
): Promise<void>;

function createAuditLogEntry(
  client: PoolClient,
  data: {
    entity_type: string;
    entity_id: string;
    action: string;
    performed_by: string;
    old_value?: Record<string, unknown>;
    new_value?: Record<string, unknown>;
  }
): Promise<void>;
```

#### ValidationSchemas (validation.ts)
**Purpose**: Zod schemas for request validation

**Interfaces**:
```typescript
export const createTaskSchema: z.ZodObject;
export const reassignTaskSchema: z.ZodObject;
export const cancelTaskSchema: z.ZodObject;
export const rejectTaskSchema: z.ZodObject;
export const completeTaskSchema: z.ZodObject;
```

### Frontend Components

#### AdminTaskManagementPage
**Purpose**: Admin dashboard for managing all tasks

**Props**: None (uses routing context)

**State**:
```typescript
{
  filters: TaskFilters;
  selectedTask: Task | null;
  actionDialog: 'reassign' | 'cancel' | null;
}
```

**API Interactions**:
- `GET /admin/tasks` - List tasks with filters
- `GET /admin/tasks/summary` - Get status counts
- `PATCH /admin/tasks/:id/reassign` - Reassign task
- `PATCH /admin/tasks/:id/cancel` - Cancel task

#### FieldCoordinatorTaskPage
**Purpose**: Field Coordinator dashboard for managing assigned tasks

**Props**: None (uses auth context)

**State**:
```typescript
{
  filters: TaskFilters;
  selectedTask: Task | null;
  actionDialog: 'accept' | 'reject' | 'complete' | null;
}
```

**API Interactions**:
- `GET /field-coordinator/tasks` - List own tasks
- `PATCH /field-coordinator/tasks/:id/accept` - Accept task
- `PATCH /field-coordinator/tasks/:id/reject` - Reject task
- `PATCH /field-coordinator/tasks/:id/start` - Start task
- `PATCH /field-coordinator/tasks/:id/complete` - Complete task

#### TaskDetailPage
**Purpose**: Detailed view with complete history

**Props**: 
```typescript
{
  taskId: string; // from route params
}
```

**API Interactions**:
- `GET /admin/tasks/:id` (Admin role)
- `GET /field-coordinator/tasks/:id` (Field Coordinator role)

#### TaskListTable
**Purpose**: Reusable table component for displaying tasks

**Props**:
```typescript
interface TaskListTableProps {
  tasks: Task[];
  showCoordinator?: boolean;
  onTaskClick: (task: Task) => void;
  onAction?: (task: Task, action: string) => void;
}
```

#### TaskStatusBadge
**Purpose**: Visual status indicator component

**Props**:
```typescript
interface TaskStatusBadgeProps {
  status: TaskStatus;
  className?: string;
}
```

#### TaskPriorityBadge
**Purpose**: Visual priority indicator component

**Props**:
```typescript
interface TaskPriorityBadgeProps {
  priority: TaskPriority;
  className?: string;
}
```

#### TaskActionDialog
**Purpose**: Modal dialogs for task actions

**Props**:
```typescript
interface TaskActionDialogProps {
  task: Task;
  action: 'accept' | 'reject' | 'reassign' | 'cancel' | 'complete';
  open: boolean;
  onClose: () => void;
  onSubmit: (data: Record<string, unknown>) => Promise<void>;
}
```

### Component Interaction Flow

```mermaid
graph TB
    subgraph "Frontend"
        AdminPage[AdminTaskManagementPage]
        CoordPage[FieldCoordinatorTaskPage]
        DetailPage[TaskDetailPage]
        Table[TaskListTable]
        Dialog[TaskActionDialog]
    end
    
    subgraph "API Layer"
        Router[TaskRouter]
        Auth[authenticate middleware]
        Authz[allow middleware]
    end
    
    subgraph "Business Logic"
        Validation[ValidationSchemas]
        StateMachine[StateValidator]
        Helpers[TaskHelpers]
    end
    
    subgraph "Data Layer"
        DB[(PostgreSQL)]
    end
    
    AdminPage --> Table
    CoordPage --> Table
    AdminPage --> Dialog
    CoordPage --> Dialog
    Table --> DetailPage
    
    AdminPage --> Router
    CoordPage --> Router
    DetailPage --> Router
    Dialog --> Router
    
    Router --> Auth
    Auth --> Authz
    Authz --> Validation
    Validation --> StateMachine
    StateMachine --> Helpers
    Helpers --> DB
```

---

## Data Models

### Backend Data Models

#### Task Entity
```typescript
interface Task {
  task_id: string;                      // UUID
  task_title: string;                   // 3-200 chars
  task_description: string;             // 10-2000 chars
  assigned_coordinator_id: string;      // UUID -> users.user_id
  created_by: string;                   // UUID -> users.user_id
  task_priority: TaskPriority;
  task_status: TaskStatus;
  task_deadline: Date;                  // timestamptz
  assignment_date: Date;                // timestamptz
  response_timestamp: Date | null;      // timestamptz
  completed_at: Date | null;            // timestamptz
  school_id: string | null;             // UUID -> schools.school_id
  org_id: string | null;                // UUID -> organizations.org_id
  visit_id: string | null;              // UUID (future reference)
  visit_location: string | null;
  scheduled_datetime: Date | null;      // timestamptz
  supporting_instructions: string | null;
  rejection_reason: string | null;      // Min 10 chars when present
  reassignment_reason: string | null;   // Min 10 chars when present
  cancellation_reason: string | null;   // Min 10 chars when present
  reassigned_by: string | null;         // UUID -> users.user_id
  cancelled_by: string | null;          // UUID -> users.user_id
  version: number;                      // Optimistic concurrency control
  created_at: Date;                     // timestamptz
  updated_at: Date;                     // timestamptz
}

type TaskPriority = 'Low' | 'Medium' | 'High' | 'Critical';
type TaskStatus = 'Pending' | 'Accepted' | 'Rejected' | 'In_Progress' | 'Completed' | 'Cancelled';
```

#### TaskHistory Entity
```typescript
interface TaskHistory {
  history_id: string;                   // UUID
  task_id: string;                      // UUID -> tasks.task_id
  old_status: TaskStatus | null;        // null for CREATE action
  new_status: TaskStatus;
  actor_user_id: string;                // UUID -> users.user_id
  action_type: TaskActionType;
  reason_text: string | null;
  action_timestamp: Date;               // timestamptz
  created_at: Date;                     // timestamptz
}

type TaskActionType = 'CREATE' | 'ACCEPT' | 'REJECT' | 'START' | 'COMPLETE' | 'REASSIGN' | 'CANCEL';
```

### API Request Types

#### CreateTaskRequest
```typescript
interface CreateTaskRequest {
  task_title: string;                   // 3-200 chars
  task_description: string;             // 10-2000 chars
  assigned_coordinator_id: string;      // UUID
  task_priority: TaskPriority;
  task_deadline: string;                // ISO 8601 datetime
  school_id?: string;                   // UUID
  org_id?: string;                      // UUID
  visit_location?: string;
  scheduled_datetime?: string;          // ISO 8601 datetime
  supporting_instructions?: string;
}
```

#### ReassignTaskRequest
```typescript
interface ReassignTaskRequest {
  new_coordinator_id: string;           // UUID
  reassignment_reason: string;          // Min 10 chars
}
```

#### CancelTaskRequest
```typescript
interface CancelTaskRequest {
  cancellation_reason: string;          // Min 10 chars
}
```

#### RejectTaskRequest
```typescript
interface RejectTaskRequest {
  rejection_reason: string;             // 10-1000 chars
}
```

#### CompleteTaskRequest
```typescript
interface CompleteTaskRequest {
  completion_notes?: string;            // Max 2000 chars
}
```

#### TaskListQueryParams
```typescript
interface TaskListQueryParams {
  page?: number;                        // Default: 1
  page_size?: number;                   // Default: 20, max: 100
  status?: string;                      // TaskStatus value
  coordinator_id?: string;              // UUID (Admin only)
  school_id?: string;                   // UUID (Admin only)
  priority?: string;                    // TaskPriority value
  overdue?: 'true' | 'false';          // Boolean as string
}
```

### API Response Types

#### TaskResponse
```typescript
interface TaskResponse extends Task {
  coordinator_full_name?: string;       // Joined from users
  coordinator_email?: string;           // Joined from users
  coordinator_phone?: string;           // Joined from users
  creator_full_name?: string;           // Joined from users
  school_name?: string;                 // Joined from schools
  district?: string;                    // Joined from schools
  org_name?: string;                    // Joined from organizations
  is_overdue?: boolean;                 // Computed field
}
```

#### TaskDetailResponse
```typescript
interface TaskDetailResponse extends TaskResponse {
  history: TaskHistoryResponse[];
}
```

#### TaskHistoryResponse
```typescript
interface TaskHistoryResponse extends TaskHistory {
  actor_full_name: string;              // Joined from users
}
```

#### PaginatedTaskResponse
```typescript
interface PaginatedTaskResponse {
  data: TaskResponse[];
  page: number;
  page_size: number;
  total_count: number;
}
```

#### TaskSummaryResponse
```typescript
interface TaskSummaryResponse {
  pending: number;
  accepted: number;
  in_progress: number;
  completed: number;
  rejected: number;
  cancelled: number;
}
```

### Frontend State Models

#### TaskFilters
```typescript
interface TaskFilters {
  status?: TaskStatus;
  priority?: TaskPriority;
  coordinator_id?: string;              // Admin only
  school_id?: string;                   // Admin only
  overdue?: boolean;
}
```

#### TaskActionDialogState
```typescript
interface TaskActionDialogState {
  open: boolean;
  action: 'accept' | 'reject' | 'reassign' | 'cancel' | 'complete' | null;
  task: Task | null;
  loading: boolean;
  error: string | null;
}
```

#### TaskListState
```typescript
interface TaskListState {
  tasks: TaskResponse[];
  loading: boolean;
  error: string | null;
  filters: TaskFilters;
  pagination: {
    page: number;
    page_size: number;
    total_count: number;
  };
}
```

---

## Database Design

### Schema Overview

The task system adds two new tables (`tasks`, `task_history`) and two new enum types (`task_priority`, `task_status`) to the existing database schema.

### Enum Types

```sql
CREATE TYPE task_priority AS ENUM ('Low', 'Medium', 'High', 'Critical');
CREATE TYPE task_status AS ENUM ('Pending', 'Accepted', 'Rejected', 'In_Progress', 'Completed', 'Cancelled');
```

### Tasks Table

```sql
CREATE TABLE tasks (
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
  visit_id uuid,  -- Reference to future visits table
  visit_location text,
  scheduled_datetime timestamptz,
  supporting_instructions text,
  
  -- Reason fields (required in specific states)
  rejection_reason text,
  reassignment_reason text,
  cancellation_reason text,
  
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
```

### Task History Table

```sql
CREATE TABLE task_history (
  -- Primary identification
  history_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id uuid NOT NULL REFERENCES tasks(task_id) ON DELETE RESTRICT,
  
  -- Status transition
  old_status task_status,  -- NULL for initial creation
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
```

### Indexes

```sql
-- Primary query patterns
CREATE INDEX idx_tasks_assigned_coordinator ON tasks(assigned_coordinator_id, task_status, assignment_date DESC);
CREATE INDEX idx_tasks_overdue ON tasks(task_status, task_deadline) WHERE task_status NOT IN ('Completed', 'Cancelled');
CREATE INDEX idx_tasks_school ON tasks(school_id) WHERE school_id IS NOT NULL;

-- History queries
CREATE INDEX idx_task_history_task_time ON task_history(task_id, action_timestamp ASC);
```

### Updated Trigger

```sql
-- Add tasks to the existing updated_at trigger
CREATE TRIGGER tasks_updated_at 
  BEFORE UPDATE ON tasks 
  FOR EACH ROW 
  EXECUTE FUNCTION set_updated_at();
```

### Migration File: 004_task_assignment.sql

```sql
-- Migration 004: Field Coordinator Task Assignment System
-- Description: Adds task management tables for assigning and tracking field coordinator work

-- Create enum types
CREATE TYPE task_priority AS ENUM ('Low', 'Medium', 'High', 'Critical');
CREATE TYPE task_status AS ENUM ('Pending', 'Accepted', 'Rejected', 'In_Progress', 'Completed', 'Cancelled');

-- Create tasks table
CREATE TABLE tasks (
  task_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  task_title varchar(200) NOT NULL,
  task_description text NOT NULL,
  assigned_coordinator_id uuid NOT NULL REFERENCES users(user_id) ON DELETE RESTRICT,
  created_by uuid NOT NULL REFERENCES users(user_id) ON DELETE RESTRICT,
  task_priority task_priority NOT NULL,
  task_status task_status NOT NULL,
  task_deadline timestamptz NOT NULL,
  assignment_date timestamptz NOT NULL,
  response_timestamp timestamptz,
  completed_at timestamptz,
  school_id uuid REFERENCES schools(school_id) ON DELETE RESTRICT,
  org_id uuid REFERENCES organizations(org_id) ON DELETE RESTRICT,
  visit_id uuid,
  visit_location text,
  scheduled_datetime timestamptz,
  supporting_instructions text,
  rejection_reason text,
  reassignment_reason text,
  cancellation_reason text,
  reassigned_by uuid REFERENCES users(user_id) ON DELETE RESTRICT,
  cancelled_by uuid REFERENCES users(user_id) ON DELETE RESTRICT,
  version integer NOT NULL DEFAULT 1,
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
CREATE TABLE task_history (
  history_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id uuid NOT NULL REFERENCES tasks(task_id) ON DELETE RESTRICT,
  old_status task_status,
  new_status task_status NOT NULL,
  actor_user_id uuid REFERENCES users(user_id) ON DELETE RESTRICT,
  action_type varchar(50) NOT NULL,
  reason_text text,
  action_timestamp timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  
  CHECK (action_type IN ('CREATE', 'ACCEPT', 'REJECT', 'START', 'COMPLETE', 'REASSIGN', 'CANCEL'))
);

-- Create indexes
CREATE INDEX idx_tasks_assigned_coordinator ON tasks(assigned_coordinator_id, task_status, assignment_date DESC);
CREATE INDEX idx_tasks_overdue ON tasks(task_status, task_deadline) WHERE task_status NOT IN ('Completed', 'Cancelled');
CREATE INDEX idx_tasks_school ON tasks(school_id) WHERE school_id IS NOT NULL;
CREATE INDEX idx_task_history_task_time ON task_history(task_id, action_timestamp ASC);

-- Add updated_at trigger
CREATE TRIGGER tasks_updated_at 
  BEFORE UPDATE ON tasks 
  FOR EACH ROW 
  EXECUTE FUNCTION set_updated_at();

-- Migration is idempotent - can be run multiple times safely
-- Check if types exist before creating
DO $$ 
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'task_priority') THEN
    CREATE TYPE task_priority AS ENUM ('Low', 'Medium', 'High', 'Critical');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'task_status') THEN
    CREATE TYPE task_status AS ENUM ('Pending', 'Accepted', 'Rejected', 'In_Progress', 'Completed', 'Cancelled');
  END IF;
END $$;
```

---

## State Machine Design

### Task Status Transitions

```mermaid
stateDiagram-v2
    [*] --> Pending: Admin creates task
    
    Pending --> Accepted: Coordinator accepts
    Pending --> Rejected: Coordinator rejects<br/>(reason required)
    Pending --> Cancelled: Admin cancels<br/>(reason required)
    
    Accepted --> In_Progress: Coordinator starts work
    Accepted --> Cancelled: Admin cancels<br/>(reason required)
    
    In_Progress --> Completed: Coordinator completes<br/>(optional notes)
    In_Progress --> Cancelled: Admin cancels<br/>(reason required)
    
    Rejected --> Pending: Admin reassigns<br/>(reason required)
    
    Completed --> [*]
    Cancelled --> [*]
```

### Transition Rules Matrix

| Current Status | Next Status | Actor | Validation Requirements |
|---------------|-------------|-------|------------------------|
| Pending | Accepted | Field Coordinator | Must be assigned coordinator |
| Pending | Rejected | Field Coordinator | Must be assigned coordinator, rejection_reason required (min 10 chars) |
| Pending | Cancelled | Admin | cancellation_reason required (min 10 chars) |
| Accepted | In_Progress | Field Coordinator | Must be assigned coordinator |
| Accepted | Cancelled | Admin | cancellation_reason required (min 10 chars) |
| In_Progress | Completed | Field Coordinator | Must be assigned coordinator, completion_notes optional |
| In_Progress | Cancelled | Admin | cancellation_reason required (min 10 chars) |
| Rejected | Pending | Admin | Reassignment with new_coordinator_id, reassignment_reason required (min 10 chars) |

### Forbidden Transitions

- Cannot transition FROM Completed or Cancelled to any state (final states)
- Cannot transition TO Pending except through Admin reassignment from Rejected
- Field Coordinators cannot transition tasks not assigned to them
- Field Coordinators cannot cancel tasks (Admin-only)
- Field Coordinators cannot reassign tasks (Admin-only)

---

## API Design

### Admin Endpoints

#### POST /admin/tasks

Create a new task and assign it to a Field Coordinator.

**Authentication**: Required  
**Authorization**: Admin role only

**Request Body**:
```typescript
{
  task_title: string;           // 3-200 chars
  task_description: string;     // 10-2000 chars
  assigned_coordinator_id: string; // UUID of FIELD_COORDINATOR user
  task_priority: 'Low' | 'Medium' | 'High' | 'Critical';
  task_deadline: string;        // ISO 8601 timestamp, must be future
  school_id?: string;           // Optional UUID
  org_id?: string;              // Optional UUID
  visit_location?: string;      // Optional text
  scheduled_datetime?: string;  // Optional ISO 8601 timestamp
  supporting_instructions?: string; // Optional text
}
```

**Zod Schema**:
```typescript
const createTaskSchema = z.object({
  task_title: z.string().min(3).max(200),
  task_description: z.string().min(10).max(2000),
  assigned_coordinator_id: z.string().uuid(),
  task_priority: z.enum(['Low', 'Medium', 'High', 'Critical']),
  task_deadline: z.string().datetime(),
  school_id: z.string().uuid().optional(),
  org_id: z.string().uuid().optional(),
  visit_location: z.string().optional(),
  scheduled_datetime: z.string().datetime().optional(),
  supporting_instructions: z.string().optional(),
});
```

**Response**: 201 Created
```typescript
{
  task_id: string;
  task_title: string;
  task_description: string;
  assigned_coordinator_id: string;
  created_by: string;
  task_priority: string;
  task_status: 'Pending';
  task_deadline: string;
  assignment_date: string;
  version: number;
  created_at: string;
  updated_at: string;
  // ... other fields
}
```

**Error Codes**:
- `401 UNAUTHENTICATED`: Missing or invalid JWT token
- `403 FORBIDDEN`: User is not an Admin
- `400 VALIDATION_ERROR`: Invalid request body
- `400 INVALID_ROLE`: assigned_coordinator_id is not a FIELD_COORDINATOR
- `400 INACTIVE_USER`: assigned_coordinator_id is not active
- `400 COORDINATOR_NOT_ASSIGNED_TO_SCHOOL`: Coordinator not in field_coordinator_schools for the specified school
- `404 NOT_FOUND`: Referenced school_id or org_id does not exist

**Example Request**:
```bash
curl -X POST https://api.example.com/api/v1/admin/tasks \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "task_title": "Verify Chemistry Lab Assessment",
    "task_description": "Review and verify the chemistry laboratory assessment submitted by GHSS Kolar. Check equipment condition ratings and student impact data for accuracy.",
    "assigned_coordinator_id": "550e8400-e29b-41d4-a716-446655440000",
    "task_priority": "High",
    "task_deadline": "2026-10-15T17:00:00Z",
    "school_id": "660e8400-e29b-41d4-a716-446655440000",
    "supporting_instructions": "Focus on the new glassware inventory additions."
  }'
```

---

#### GET /admin/tasks

List all tasks with filtering and pagination.

**Authentication**: Required  
**Authorization**: Admin role only

**Query Parameters**:
```typescript
{
  page?: number;                // Default: 1
  page_size?: number;           // Default: 20, max: 100
  status?: string;              // Filter by task_status
  coordinator_id?: string;      // Filter by assigned coordinator
  school_id?: string;           // Filter by school
  priority?: string;            // Filter by task_priority
  overdue?: 'true' | 'false';   // Filter overdue tasks
}
```

**Response**: 200 OK
```typescript
{
  data: Array<{
    task_id: string;
    task_title: string;
    task_description: string;
    assigned_coordinator_id: string;
    coordinator_full_name: string;
    coordinator_email: string;
    task_status: string;
    task_priority: string;
    task_deadline: string;
    assignment_date: string;
    response_timestamp: string | null;
    school_id: string | null;
    school_name: string | null;
    org_name: string | null;
    is_overdue: boolean;
    // ... other fields
  }>;
  page: number;
  page_size: number;
  total_count: number;
}
```

**Example Request**:
```bash
curl "https://api.example.com/api/v1/admin/tasks?status=Pending&priority=High&page=1&page_size=20" \
  -H "Authorization: Bearer $TOKEN"
```

---

#### GET /admin/tasks/:taskId

Get detailed task information including history.

**Authentication**: Required  
**Authorization**: Admin role only

**Response**: 200 OK
```typescript
{
  task_id: string;
  task_title: string;
  task_description: string;
  assigned_coordinator_id: string;
  coordinator_full_name: string;
  coordinator_email: string;
  coordinator_phone: string;
  created_by: string;
  creator_full_name: string;
  task_status: string;
  task_priority: string;
  task_deadline: string;
  assignment_date: string;
  response_timestamp: string | null;
  completed_at: string | null;
  school_id: string | null;
  school_name: string | null;
  rejection_reason: string | null;
  reassignment_reason: string | null;
  cancellation_reason: string | null;
  history: Array<{
    history_id: string;
    old_status: string | null;
    new_status: string;
    actor_full_name: string;
    action_type: string;
    reason_text: string | null;
    action_timestamp: string;
  }>;
  // ... other fields
}
```

**Error Codes**:
- `404 NOT_FOUND`: Task not found

---

#### PATCH /admin/tasks/:taskId/reassign

Reassign a rejected or pending task to a different Field Coordinator.

**Authentication**: Required  
**Authorization**: Admin role only

**Request Body**:
```typescript
{
  new_coordinator_id: string;    // UUID of FIELD_COORDINATOR user
  reassignment_reason: string;   // Min 10 chars
}
```

**Zod Schema**:
```typescript
const reassignSchema = z.object({
  new_coordinator_id: z.string().uuid(),
  reassignment_reason: z.string().min(10),
});
```

**Response**: 200 OK (returns updated task)

**Error Codes**:
- `400 INACTIVE_USER`: new_coordinator_id is not active
- `400 COORDINATOR_NOT_ASSIGNED_TO_SCHOOL`: New coordinator not assigned to the school
- `409 INVALID_STATUS_FOR_REASSIGNMENT`: Task status is not Pending or Rejected
- `404 NOT_FOUND`: Task not found

---

#### PATCH /admin/tasks/:taskId/cancel

Cancel an active task.

**Authentication**: Required  
**Authorization**: Admin role only

**Request Body**:
```typescript
{
  cancellation_reason: string;   // Min 10 chars
}
```

**Response**: 200 OK (returns updated task)

**Error Codes**:
- `409 ALREADY_FINAL_STATUS`: Task is already Completed or Cancelled
- `404 NOT_FOUND`: Task not found

---

#### GET /admin/tasks/:taskId/history

Get complete history for a task.

**Authentication**: Required  
**Authorization**: Admin role only

**Response**: 200 OK
```typescript
{
  data: Array<{
    history_id: string;
    task_id: string;
    old_status: string | null;
    new_status: string;
    actor_user_id: string;
    actor_full_name: string;
    action_type: string;
    reason_text: string | null;
    action_timestamp: string;
  }>;
}
```

---

### Field Coordinator Endpoints

#### GET /field-coordinator/tasks

List tasks assigned to the authenticated coordinator.

**Authentication**: Required  
**Authorization**: Field Coordinator role only

**Query Parameters**:
```typescript
{
  page?: number;                // Default: 1
  page_size?: number;           // Default: 20
  status?: string;              // Filter by task_status
  priority?: string;            // Filter by task_priority
}
```

**Response**: 200 OK
```typescript
{
  data: Array<{
    task_id: string;
    task_title: string;
    task_description: string;
    task_status: string;
    task_priority: string;
    task_deadline: string;
    assignment_date: string;
    school_id: string | null;
    school_name: string | null;
    school_district: string | null;
    org_name: string | null;
    visit_location: string | null;
    scheduled_datetime: string | null;
    supporting_instructions: string | null;
    is_overdue: boolean;
  }>;
  page: number;
  page_size: number;
  total_count: number;
}
```

**Error Codes**:
- `403 FORBIDDEN`: User is not a Field Coordinator

---

#### GET /field-coordinator/tasks/:taskId

Get detailed information for an assigned task.

**Authentication**: Required  
**Authorization**: Field Coordinator role only, must be assigned coordinator

**Response**: 200 OK (similar structure to admin detail endpoint, but without full history)

**Error Codes**:
- `403 UNAUTHORIZED_TASK_ACCESS`: Task is not assigned to this coordinator
- `404 NOT_FOUND`: Task not found

---

#### PATCH /field-coordinator/tasks/:taskId/accept

Accept a pending task.

**Authentication**: Required  
**Authorization**: Field Coordinator role only, must be assigned coordinator

**Request Body**: Empty `{}`

**Response**: 200 OK (returns updated task)

**Error Codes**:
- `403 UNAUTHORIZED_TASK_ACCESS`: Task is not assigned to this coordinator
- `409 INVALID_STATUS_TRANSITION`: Task status is not Pending
- `404 NOT_FOUND`: Task not found

---

#### PATCH /field-coordinator/tasks/:taskId/reject

Reject a pending task with documented reason.

**Authentication**: Required  
**Authorization**: Field Coordinator role only, must be assigned coordinator

**Request Body**:
```typescript
{
  rejection_reason: string;   // Min 10 chars, max 1000 chars
}
```

**Zod Schema**:
```typescript
const rejectSchema = z.object({
  rejection_reason: z.string().min(10).max(1000),
});
```

**Response**: 200 OK (returns updated task)

**Error Codes**:
- `403 UNAUTHORIZED_TASK_ACCESS`: Task is not assigned to this coordinator
- `409 INVALID_STATUS_TRANSITION`: Task status is not Pending
- `400 VALIDATION_ERROR`: rejection_reason is missing or too short

---

#### PATCH /field-coordinator/tasks/:taskId/start

Move an accepted task to in-progress status.

**Authentication**: Required  
**Authorization**: Field Coordinator role only, must be assigned coordinator

**Request Body**: Empty `{}`

**Response**: 200 OK (returns updated task)

**Error Codes**:
- `403 UNAUTHORIZED_TASK_ACCESS`: Task is not assigned to this coordinator
- `409 INVALID_STATUS_TRANSITION`: Task status is not Accepted

---

#### PATCH /field-coordinator/tasks/:taskId/complete

Mark an in-progress task as completed.

**Authentication**: Required  
**Authorization**: Field Coordinator role only, must be assigned coordinator

**Request Body**:
```typescript
{
  completion_notes?: string;   // Optional, max 2000 chars
}
```

**Zod Schema**:
```typescript
const completeSchema = z.object({
  completion_notes: z.string().max(2000).optional(),
});
```

**Response**: 200 OK (returns updated task with completed_at timestamp)

**Error Codes**:
- `403 UNAUTHORIZED_TASK_ACCESS`: Task is not assigned to this coordinator
- `409 INVALID_STATUS_TRANSITION`: Task status is not In_Progress

---

## Backend Module Design

### File Structure

```
backend/src/modules/tasks/
├── routes.ts           # Main route definitions
├── validation.ts       # Zod schemas
├── state-machine.ts    # State transition validation logic
└── helpers.ts          # Utility functions for queries
```

### routes.ts Structure

```typescript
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
import { validateTransition, canTransition } from './state-machine';
import { 
  isCoordinatorAssignedToSchool,
  createTaskHistoryEntry,
  createAuditLogEntry 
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
          'SELECT school_id FROM schools WHERE school_id = $1',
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
            'Field Coordinator is not assigned to this school.'
          );
        }
      }
      
      // Insert task
      const taskResult = await client.query(
        `INSERT INTO tasks (
          task_title, task_description, assigned_coordinator_id, created_by,
          task_priority, task_status, task_deadline, assignment_date,
          school_id, org_id, visit_location, scheduled_datetime, supporting_instructions
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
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
          task_title: data.task_title,
          assigned_coordinator_id: data.assigned_coordinator_id,
          task_priority: data.task_priority,
          task_status: 'Pending',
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
    
    const filters: string[] = [];
    const values: unknown[] = [];
    let paramIndex = 1;
    
    // Build WHERE clause
    if (req.query.status) {
      values.push(req.query.status);
      filters.push(`t.task_status = $${paramIndex++}`);
    }
    
    if (req.query.coordinator_id) {
      values.push(req.query.coordinator_id);
      filters.push(`t.assigned_coordinator_id = $${paramIndex++}`);
    }
    
    if (req.query.school_id) {
      values.push(req.query.school_id);
      filters.push(`t.school_id = $${paramIndex++}`);
    }
    
    if (req.query.priority) {
      values.push(req.query.priority);
      filters.push(`t.task_priority = $${paramIndex++}`);
    }
    
    if (req.query.overdue === 'true') {
      filters.push(`t.task_deadline < now() AND t.task_status NOT IN ('Completed', 'Cancelled')`);
    }
    
    const whereClause = filters.length > 0 ? `WHERE ${filters.join(' AND ')}` : '';
    
    // Query tasks with coordinator info
    const tasksQuery = `
      SELECT 
        t.*,
        u.full_name AS coordinator_full_name,
        u.email AS coordinator_email,
        s.school_name,
        s.district,
        o.org_name,
        CASE 
          WHEN t.task_deadline < now() AND t.task_status NOT IN ('Completed', 'Cancelled')
          THEN true
          ELSE false
        END AS is_overdue
      FROM tasks t
      LEFT JOIN users u ON u.user_id = t.assigned_coordinator_id
      LEFT JOIN schools s ON s.school_id = t.school_id
      LEFT JOIN organizations o ON o.org_id = t.org_id
      ${whereClause}
      ORDER BY t.assignment_date DESC
      LIMIT $${paramIndex} OFFSET $${paramIndex + 1}
    `;
    
    const countQuery = `
      SELECT COUNT(*) FROM tasks t ${whereClause}
    `;
    
    values.push(pageSize, offset);
    
    const [tasks, count] = await Promise.all([
      pool.query(tasksQuery, values),
      pool.query(countQuery, values.slice(0, -2)),
    ]);
    
    res.json(paged(tasks.rows, page, pageSize, count.rows[0].count));
  } catch (error) {
    next(error);
  }
});

// PATCH /admin/tasks/:taskId/reassign
taskRouter.patch('/admin/tasks/:taskId/reassign', allow('ADMIN'), async (req, res, next) => {
  try {
    const data = reassignTaskSchema.parse(req.body);
    
    const result = await inTransaction(async (client) => {
      // Lock task
      const taskQuery = await client.query(
        'SELECT * FROM tasks WHERE task_id = $1 FOR UPDATE',
        [req.params.taskId]
      );
      
      if (!taskQuery.rowCount) {
        throw new ApiError(404, 'NOT_FOUND', 'Task not found.');
      }
      
      const task = taskQuery.rows[0];
      
      // Validate status allows reassignment
      if (!['Pending', 'Rejected'].includes(task.task_status)) {
        throw new ApiError(
          409,
          'INVALID_STATUS_FOR_REASSIGNMENT',
          `Cannot reassign task with status ${task.task_status}.`
        );
      }
      
      // Validate new coordinator
      const coordinatorCheck = await client.query(
        'SELECT user_id, role, is_active FROM users WHERE user_id = $1',
        [data.new_coordinator_id]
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
      
      // Validate school assignment if applicable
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
      await client.query(
        `UPDATE tasks SET 
          assigned_coordinator_id = $1,
          task_status = 'Pending',
          reassignment_reason = $2,
          reassigned_by = $3,
          rejection_reason = NULL,
          response_timestamp = NULL,
          version = version + 1
        WHERE task_id = $4`,
        [data.new_coordinator_id, data.reassignment_reason, req.principal!.userId, req.params.taskId]
      );
      
      // Create history entry
      await createTaskHistoryEntry(client, {
        task_id: task.task_id,
        old_status: task.task_status,
        new_status: 'Pending',
        actor_user_id: req.principal!.userId,
        action_type: 'REASSIGN',
        reason_text: data.reassignment_reason,
      });
      
      // Create audit log entry
      await createAuditLogEntry(client, {
        entity_type: 'Task',
        entity_id: task.task_id,
        action: 'REASSIGN',
        performed_by: req.principal!.userId,
        old_value: { assigned_coordinator_id: task.assigned_coordinator_id },
        new_value: {
          assigned_coordinator_id: data.new_coordinator_id,
          reassignment_reason: data.reassignment_reason,
        },
      });
      
      return (await client.query('SELECT * FROM tasks WHERE task_id = $1', [req.params.taskId])).rows[0];
    });
    
    res.json(result);
  } catch (error) {
    next(error);
  }
});

// Additional admin routes...

// ===== FIELD COORDINATOR ROUTES =====

// GET /field-coordinator/tasks
taskRouter.get('/field-coordinator/tasks', allow('FIELD_COORDINATOR'), async (req, res, next) => {
  try {
    const { page, pageSize, offset } = pagination(req);
    
    const filters: string[] = ['t.assigned_coordinator_id = $1'];
    const values: unknown[] = [req.principal!.userId];
    let paramIndex = 2;
    
    if (req.query.status) {
      values.push(req.query.status);
      filters.push(`t.task_status = $${paramIndex++}`);
    }
    
    if (req.query.priority) {
      values.push(req.query.priority);
      filters.push(`t.task_priority = $${paramIndex++}`);
    }
    
    const whereClause = `WHERE ${filters.join(' AND ')}`;
    
    const tasksQuery = `
      SELECT 
        t.*,
        s.school_name,
        s.district,
        o.org_name,
        CASE 
          WHEN t.task_deadline < now() AND t.task_status NOT IN ('Completed', 'Cancelled')
          THEN true
          ELSE false
        END AS is_overdue
      FROM tasks t
      LEFT JOIN schools s ON s.school_id = t.school_id
      LEFT JOIN organizations o ON o.org_id = t.org_id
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
    
    const countQuery = `SELECT COUNT(*) FROM tasks t ${whereClause}`;
    
    values.push(pageSize, offset);
    
    const [tasks, count] = await Promise.all([
      pool.query(tasksQuery, values),
      pool.query(countQuery, values.slice(0, -2)),
    ]);
    
    res.json(paged(tasks.rows, page, pageSize, count.rows[0].count));
  } catch (error) {
    next(error);
  }
});

// PATCH /field-coordinator/tasks/:taskId/accept
taskRouter.patch('/field-coordinator/tasks/:taskId/accept', allow('FIELD_COORDINATOR'), async (req, res, next) => {
  try {
    const result = await inTransaction(async (client) => {
      const taskQuery = await client.query(
        'SELECT * FROM tasks WHERE task_id = $1 FOR UPDATE',
        [req.params.taskId]
      );
      
      if (!taskQuery.rowCount) {
        throw new ApiError(404, 'NOT_FOUND', 'Task not found.');
      }
      
      const task = taskQuery.rows[0];
      
      // Verify ownership
      if (task.assigned_coordinator_id !== req.principal!.userId) {
        throw new ApiError(403, 'UNAUTHORIZED_TASK_ACCESS', 'This task is not assigned to you.');
      }
      
      // Validate transition
      if (task.task_status !== 'Pending') {
        throw new ApiError(
          409,
          'INVALID_STATUS_TRANSITION',
          `Cannot accept task with status ${task.task_status}.`
        );
      }
      
      // Update task
      await client.query(
        `UPDATE tasks SET 
          task_status = 'Accepted',
          response_timestamp = now(),
          version = version + 1
        WHERE task_id = $1`,
        [req.params.taskId]
      );
      
      // Create history entry
      await createTaskHistoryEntry(client, {
        task_id: task.task_id,
        old_status: 'Pending',
        new_status: 'Accepted',
        actor_user_id: req.principal!.userId,
        action_type: 'ACCEPT',
      });
      
      // Create audit log entry
      await createAuditLogEntry(client, {
        entity_type: 'Task',
        entity_id: task.task_id,
        action: 'ACCEPT',
        performed_by: req.principal!.userId,
        old_value: { task_status: 'Pending' },
        new_value: { task_status: 'Accepted' },
      });
      
      return (await client.query('SELECT * FROM tasks WHERE task_id = $1', [req.params.taskId])).rows[0];
    });
    
    res.json(result);
  } catch (error) {
    next(error);
  }
});

// Additional field coordinator routes...
```

### validation.ts

```typescript
import { z } from 'zod';

export const createTaskSchema = z.object({
  task_title: z.string().min(3).max(200),
  task_description: z.string().min(10).max(2000),
  assigned_coordinator_id: z.string().uuid(),
  task_priority: z.enum(['Low', 'Medium', 'High', 'Critical']),
  task_deadline: z.string().datetime(),
  school_id: z.string().uuid().optional(),
  org_id: z.string().uuid().optional(),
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
```

### state-machine.ts

```typescript
import { ApiError } from '../../shared/errors';

export type TaskStatus = 
  | 'Pending'
  | 'Accepted'
  | 'Rejected'
  | 'In_Progress'
  | 'Completed'
  | 'Cancelled';

export type TaskTransition = {
  from: TaskStatus;
  to: TaskStatus;
  requiresAdmin?: boolean;
  requiresOwnership?: boolean;
  requiresReason?: boolean;
};

const ALLOWED_TRANSITIONS: TaskTransition[] = [
  { from: 'Pending', to: 'Accepted', requiresOwnership: true },
  { from: 'Pending', to: 'Rejected', requiresOwnership: true, requiresReason: true },
  { from: 'Pending', to: 'Cancelled', requiresAdmin: true, requiresReason: true },
  { from: 'Accepted', to: 'In_Progress', requiresOwnership: true },
  { from: 'Accepted', to: 'Cancelled', requiresAdmin: true, requiresReason: true },
  { from: 'In_Progress', to: 'Completed', requiresOwnership: true },
  { from: 'In_Progress', to: 'Cancelled', requiresAdmin: true, requiresReason: true },
  { from: 'Rejected', to: 'Pending', requiresAdmin: true, requiresReason: true },
];

export function canTransition(
  currentStatus: TaskStatus,
  newStatus: TaskStatus
): boolean {
  return ALLOWED_TRANSITIONS.some(
    (t) => t.from === currentStatus && t.to === newStatus
  );
}

export function validateTransition(
  currentStatus: TaskStatus,
  newStatus: TaskStatus,
  isAdmin: boolean,
  isOwner: boolean,
  hasReason: boolean
): void {
  const transition = ALLOWED_TRANSITIONS.find(
    (t) => t.from === currentStatus && t.to === newStatus
  );
  
  if (!transition) {
    throw new ApiError(
      409,
      'INVALID_STATUS_TRANSITION',
      `Cannot transition from ${currentStatus} to ${newStatus}.`
    );
  }
  
  if (transition.requiresAdmin && !isAdmin) {
    throw new ApiError(
      403,
      'FORBIDDEN',
      'This transition requires Admin role.'
    );
  }
  
  if (transition.requiresOwnership && !isOwner) {
    throw new ApiError(
      403,
      'UNAUTHORIZED_TASK_ACCESS',
      'This transition requires task ownership.'
    );
  }
  
  if (transition.requiresReason && !hasReason) {
    throw new ApiError(
      400,
      'VALIDATION_ERROR',
      'This transition requires a reason.'
    );
  }
}
```

### helpers.ts

```typescript
import { PoolClient } from 'pg';

export async function isCoordinatorAssignedToSchool(
  client: PoolClient,
  coordinatorUserId: string,
  schoolId: string
): Promise<boolean> {
  const result = await client.query(
    `SELECT 1 FROM field_coordinator_schools 
     WHERE coordinator_user_id = $1 AND school_id = $2`,
    [coordinatorUserId, schoolId]
  );
  return result.rowCount > 0;
}

export async function createTaskHistoryEntry(
  client: PoolClient,
  data: {
    task_id: string;
    old_status: string | null;
    new_status: string;
    actor_user_id: string;
    action_type: string;
    reason_text?: string;
  }
): Promise<void> {
  await client.query(
    `INSERT INTO task_history (
      task_id, old_status, new_status, actor_user_id, action_type, reason_text
    ) VALUES ($1, $2, $3, $4, $5, $6)`,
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
    `INSERT INTO audit_logs (
      entity_type, entity_id, action, performed_by, old_value, new_value
    ) VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb)`,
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
```

---

## Frontend Component Design

### Component Hierarchy

```
TaskManagement/
├── AdminTaskManagementPage.tsx      # Admin dashboard
├── FieldCoordinatorTaskPage.tsx     # Coordinator dashboard
├── TaskDetailPage.tsx               # Shared detail view
├── TaskListTable.tsx                # Reusable table component
├── TaskStatusBadge.tsx              # Status display component
├── TaskPriorityBadge.tsx            # Priority display component
├── TaskActionDialog.tsx             # Accept/Reject/Cancel dialogs
└── TaskFilters.tsx                  # Filter controls
```

### AdminTaskManagementPage.tsx

**Purpose**: Admin dashboard for viewing and managing all tasks

**Key Features**:
- Summary statistics (Pending, Accepted, In Progress, Completed, Rejected counts)
- Filterable task list (status, priority, coordinator, school, overdue)
- Action buttons (Reassign for Pending/Rejected, Cancel for active)
- Navigation to task detail view

**Component Structure**:
```typescript
export function AdminTaskManagementPage() {
  const [filters, setFilters] = useState<TaskFilters>({});
  const [selectedTask, setSelectedTask] = useState<Task | null>(null);
  const [actionDialog, setActionDialog] = useState<'reassign' | 'cancel' | null>(null);
  
  const tasksQuery = useAsync(() => api.admin.tasks.list(filters));
  const summaryQuery = useAsync(() => api.admin.tasks.summary());
  
  // Summary cards showing task counts by status
  // Filter controls
  // Task table with action buttons
  // Reassignment dialog
  // Cancellation dialog
}
```

**API Integration**:
```typescript
const api = {
  admin: {
    tasks: {
      list: (filters) => request<Page<Task>>(`/admin/tasks?${buildQuery(filters)}`),
      detail: (id) => request<TaskDetail>(`/admin/tasks/${id}`),
      reassign: (id, data) => request(`/admin/tasks/${id}/reassign`, { method: 'PATCH', body: JSON.stringify(data) }),
      cancel: (id, data) => request(`/admin/tasks/${id}/cancel`, { method: 'PATCH', body: JSON.stringify(data) }),
      history: (id) => request(`/admin/tasks/${id}/history`),
    },
  },
};
```

---

### FieldCoordinatorTaskPage.tsx

**Purpose**: Field Coordinator dashboard for viewing and managing assigned tasks

**Key Features**:
- Summary statistics (Pending, Accepted, In Progress, Completed counts)
- Priority-ordered task list
- Action buttons (Accept/Reject for Pending, Start for Accepted, Complete for In Progress)
- Overdue task highlighting

**Component Structure**:
```typescript
export function FieldCoordinatorTaskPage() {
  const [filters, setFilters] = useState<TaskFilters>({});
  const [selectedTask, setSelectedTask] = useState<Task | null>(null);
  const [actionDialog, setActionDialog] = useState<'accept' | 'reject' | 'complete' | null>(null);
  
  const tasksQuery = useAsync(() => api.coordinator.tasks.list(filters));
  
  // Summary cards
  // Filter controls (status, priority)
  // Task table ordered by priority and date
  // Accept dialog
  // Reject dialog (requires reason)
  // Complete dialog (optional notes)
}
```

**API Integration**:
```typescript
const api = {
  coordinator: {
    tasks: {
      list: (filters) => request<Page<Task>>(`/field-coordinator/tasks?${buildQuery(filters)}`),
      detail: (id) => request<TaskDetail>(`/field-coordinator/tasks/${id}`),
      accept: (id) => request(`/field-coordinator/tasks/${id}/accept`, { method: 'PATCH', body: '{}' }),
      reject: (id, data) => request(`/field-coordinator/tasks/${id}/reject`, { method: 'PATCH', body: JSON.stringify(data) }),
      start: (id) => request(`/field-coordinator/tasks/${id}/start`, { method: 'PATCH', body: '{}' }),
      complete: (id, data) => request(`/field-coordinator/tasks/${id}/complete`, { method: 'PATCH', body: JSON.stringify(data) }),
    },
  },
};
```

---

### TaskDetailPage.tsx

**Purpose**: Detailed view of a single task with complete history

**Key Features**:
- All task fields displayed
- Coordinator/Creator information (role-appropriate)
- Reason fields displayed when applicable
- Complete history timeline
- Action buttons appropriate to status and role

**Component Structure**:
```typescript
export function TaskDetailPage() {
  const { taskId } = useParams();
  const { user } = useAuth();
  
  const taskQuery = useAsync(() => {
    if (user.role === 'ADMIN') {
      return api.admin.tasks.detail(taskId);
    } else {
      return api.coordinator.tasks.detail(taskId);
    }
  });
  
  // Task metadata section
  // School/Organization details
  // Reason fields (rejection, reassignment, cancellation)
  // History timeline
  // Action buttons
}
```

---

### TaskListTable.tsx

**Purpose**: Reusable table component for displaying tasks

**Props**:
```typescript
interface TaskListTableProps {
  tasks: Task[];
  showCoordinator?: boolean;  // Admin view shows coordinator
  onTaskClick: (task: Task) => void;
  onAction?: (task: Task, action: string) => void;
}
```

**Columns**:
- Task Title
- Priority (badge)
- Status (badge)
- Assigned Coordinator (admin only)
- School (if applicable)
- Deadline (with overdue indicator)
- Assignment Date
- Actions (role-specific buttons)

---

### TaskActionDialog.tsx

**Purpose**: Modal dialogs for task actions (reject, reassign, cancel, complete)

**Variants**:
1. **Reject Dialog**: Text area for rejection_reason (required, min 10 chars)
2. **Reassign Dialog**: Coordinator dropdown + reassignment_reason text area
3. **Cancel Dialog**: Text area for cancellation_reason (required, min 10 chars)
4. **Complete Dialog**: Optional text area for completion_notes

**Validation**:
- Client-side validation for required fields and length constraints
- Real-time character count display
- Submit button disabled until valid

---

## Security Design

### Authentication Flow

```mermaid
sequenceDiagram
    participant Client
    participant API
    participant Auth as authenticate middleware
    participant Authz as allow middleware
    participant DB
    
    Client->>API: Request with Authorization header
    API->>Auth: Verify JWT token
    Auth->>DB: SELECT user FROM users WHERE user_id = $token.sub
    DB-->>Auth: User record
    Auth->>Auth: Check is_active
    Auth->>API: Set req.principal = {userId, role}
    API->>Authz: Check role
    Authz->>Authz: Verify role in allowed list
    Authz->>API: Authorization granted
    API->>DB: Execute query
    DB-->>API: Results
    API-->>Client: Response
```

### Authorization Enforcement

**Role-Based Access Control**:
1. All task endpoints require authentication (authenticate middleware)
2. Admin endpoints use `allow('ADMIN')` middleware
3. Field Coordinator endpoints use `allow('FIELD_COORDINATOR')` middleware
4. No other roles can access task endpoints

**Ownership Validation**:
1. Field Coordinators can only access tasks where `assigned_coordinator_id = req.principal.userId`
2. Ownership is enforced in SQL WHERE clauses, not client-side
3. Attempting to access another coordinator's task returns 403 UNAUTHORIZED_TASK_ACCESS

**Example Ownership Query**:
```sql
SELECT * FROM tasks 
WHERE task_id = $1 
  AND assigned_coordinator_id = $2  -- Enforces ownership
FOR UPDATE
```

### SQL Injection Prevention

1. **Parameterized Queries**: All queries use `$1, $2, ...` placeholders
2. **No String Concatenation**: Query strings never include user input directly
3. **Zod Validation**: All input validated before reaching queries
4. **Type Safety**: TypeScript ensures correct parameter types

### Input Sanitization

1. **Zod Schema Validation**: All request bodies validated with strict schemas
2. **Length Constraints**: Text fields have maximum lengths
3. **Format Validation**: UUIDs, datetimes, enums validated by Zod
4. **Whitelist Approach**: Only expected fields are accepted

---

## Error Handling

### Error Code Taxonomy

| Code | HTTP Status | Description | When Used |
|------|-------------|-------------|-----------|
| UNAUTHENTICATED | 401 | Missing or invalid JWT token | authenticate middleware |
| FORBIDDEN | 403 | User lacks permission | allow() middleware |
| UNAUTHORIZED_TASK_ACCESS | 403 | Task not owned by user | Coordinator accessing wrong task |
| NOT_FOUND | 404 | Resource not found | Task, user, school not found |
| VALIDATION_ERROR | 400 | Invalid request data | Zod validation fails |
| INVALID_ROLE | 400 | User has wrong role | Assigning to non-coordinator |
| INACTIVE_USER | 400 | User account inactive | Assigning to inactive user |
| COORDINATOR_NOT_ASSIGNED_TO_SCHOOL | 400 | Coordinator not assigned to school | School validation fails |
| INVALID_STATUS_TRANSITION | 409 | Invalid state transition | State machine rejects transition |
| INVALID_STATUS_FOR_REASSIGNMENT | 409 | Cannot reassign task | Task status doesn't allow reassignment |
| ALREADY_FINAL_STATUS | 409 | Task is completed/cancelled | Attempting to cancel completed task |
| VERSION_CONFLICT | 409 | Optimistic concurrency conflict | version mismatch |

### ApiError Usage

```typescript
// Creating errors
throw new ApiError(403, 'UNAUTHORIZED_TASK_ACCESS', 'This task is not assigned to you.');

// Error with details
throw new ApiError(409, 'VERSION_CONFLICT', 'Task changed since it was read.', {
  current: taskFromDB,
  expected: expectedVersion,
});
```

### User-Facing Error Messages

**Principles**:
1. **Clear and Actionable**: Tell users what went wrong and what they can do
2. **No Internal Details**: Don't expose database queries or stack traces
3. **Specific Codes**: Error codes allow frontend to customize messages

**Example Messages**:
- `COORDINATOR_NOT_ASSIGNED_TO_SCHOOL`: "The selected Field Coordinator is not assigned to this school. Please choose a coordinator assigned to [School Name] or update school assignments first."
- `INVALID_STATUS_TRANSITION`: "This task cannot be accepted because it is no longer in Pending status. Refresh the page to see the current status."
- `VERSION_CONFLICT`: "This task has been updated by another user. Please refresh and try again."

### Validation Error Formatting

Zod validation errors are transformed by the error handler:

```typescript
// Zod error response format
{
  error: {
    code: 'VALIDATION_ERROR',
    message: 'Request validation failed.',
    details: [
      { path: ['task_title'], message: 'String must contain at least 3 character(s)' },
      { path: ['task_deadline'], message: 'Invalid datetime' }
    ]
  }
}
```

---

## Testing Strategy

### Unit Testing

**Test Categories**:
1. **Validation Schema Tests**: Test Zod schemas accept valid input and reject invalid
2. **State Machine Tests**: Test transition validation logic
3. **Helper Function Tests**: Test utility functions in isolation

**Example Test**:
```typescript
describe('State Machine Validation', () => {
  test('allows Pending -> Accepted transition for owner', () => {
    expect(() => {
      validateTransition('Pending', 'Accepted', false, true, false);
    }).not.toThrow();
  });
  
  test('rejects Pending -> Accepted transition for non-owner', () => {
    expect(() => {
      validateTransition('Pending', 'Accepted', false, false, false);
    }).toThrow(ApiError);
  });
  
  test('requires reason for Pending -> Rejected transition', () => {
    expect(() => {
      validateTransition('Pending', 'Rejected', false, true, false);
    }).toThrow(/reason/i);
  });
});
```

### Integration Testing

**Test Scenarios**:
1. **Complete Lifecycle**: Create → Accept → Start → Complete
2. **Rejection Flow**: Create → Reject → Reassign → Accept
3. **Cancellation Flow**: Create → Accept → Cancel (by Admin)
4. **Authorization Tests**: Verify role and ownership enforcement
5. **School Assignment Validation**: Test coordinator-school validation
6. **Concurrent Updates**: Test optimistic concurrency with version conflicts

**Example Integration Test**:
```typescript
describe('Task Lifecycle', () => {
  let adminToken: string;
  let coordinatorToken: string;
  let schoolId: string;
  let taskId: string;
  
  beforeAll(async () => {
    // Setup test database, create users, schools
    adminToken = await createTestAdmin();
    coordinatorToken = await createTestCoordinator();
    schoolId = await createTestSchool();
    await assignCoordinatorToSchool(coordinatorId, schoolId);
  });
  
  afterAll(async () => {
    // Cleanup test data
  });
  
  test('Admin can create task for coordinator', async () => {
    const response = await request(app)
      .post('/api/v1/admin/tasks')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        task_title: 'Test Assessment Verification',
        task_description: 'Verify chemistry lab assessment',
        assigned_coordinator_id: coordinatorId,
        task_priority: 'High',
        task_deadline: futureDate(),
        school_id: schoolId,
      });
    
    expect(response.status).toBe(201);
    expect(response.body.task_status).toBe('Pending');
    taskId = response.body.task_id;
  });
  
  test('Coordinator can accept assigned task', async () => {
    const response = await request(app)
      .patch(`/api/v1/field-coordinator/tasks/${taskId}/accept`)
      .set('Authorization', `Bearer ${coordinatorToken}`)
      .send({});
    
    expect(response.status).toBe(200);
    expect(response.body.task_status).toBe('Accepted');
  });
  
  test('Coordinator can move task to in progress', async () => {
    const response = await request(app)
      .patch(`/api/v1/field-coordinator/tasks/${taskId}/start`)
      .set('Authorization', `Bearer ${coordinatorToken}`)
      .send({});
    
    expect(response.status).toBe(200);
    expect(response.body.task_status).toBe('In_Progress');
  });
  
  test('Coordinator can complete task', async () => {
    const response = await request(app)
      .patch(`/api/v1/field-coordinator/tasks/${taskId}/complete`)
      .set('Authorization', `Bearer ${coordinatorToken}`)
      .send({ completion_notes: 'Assessment verified successfully' });
    
    expect(response.status).toBe(200);
    expect(response.body.task_status).toBe('Completed');
    expect(response.body.completed_at).toBeTruthy();
  });
  
  test('Task history records all transitions', async () => {
    const response = await request(app)
      .get(`/api/v1/admin/tasks/${taskId}/history`)
      .set('Authorization', `Bearer ${adminToken}`);
    
    expect(response.status).toBe(200);
    expect(response.body.data).toHaveLength(4);  // CREATE, ACCEPT, START, COMPLETE
    expect(response.body.data[0].action_type).toBe('CREATE');
    expect(response.body.data[3].action_type).toBe('COMPLETE');
  });
});
```

### Test Data Setup/Teardown

**Setup Strategy**:
1. Use test database separate from development
2. Run migrations before test suite
3. Create test fixtures (users, schools, coordinator assignments)
4. Use transactions for test isolation when possible

**Teardown Strategy**:
1. Delete test data after each test or test suite
2. Use CASCADE deletes where appropriate
3. Reset sequences if needed

### Coverage Requirements

**Minimum Coverage Targets**:
- **Unit Tests**: 90% coverage for business logic (state machine, helpers)
- **Integration Tests**: 80% coverage for API routes
- **Critical Paths**: 100% coverage for authorization and state transitions

**Coverage Gaps Acceptable**:
- Error logging statements
- Database connection setup
- Type definitions

---

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system—essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

### Property 1: Task Status Integrity

*For any* task status transition, the new status SHALL only be reachable from the current status according to the defined state machine rules.

**Validates: Requirements 9.1, 9.2, 9.3, 9.4, 9.5, 9.6, 9.7, 9.8, 9.9, 9.10**

### Property 2: Task Ownership Enforcement

*For any* Field Coordinator operation on a task, the operation SHALL only succeed if assigned_coordinator_id equals the authenticated user_id.

**Validates: Requirements 6.2, 7.3, 8.3, 10.3, 10.4, 10.6, 10.7**

### Property 3: Role-Based Authorization

*For any* API request to task endpoints, access SHALL be granted only if the user's role matches the endpoint's allowed roles.

**Validates: Requirements 5.7, 10.1, 10.2, 10.5, 14.13, 14.14, 14.15**

### Property 4: School Assignment Validation

*For any* task with a school_id, the assigned coordinator SHALL exist in field_coordinator_schools for that school_id at the time of task creation or reassignment.

**Validates: Requirements 1.17, 3.13, 19.1, 19.2, 19.3**

### Property 5: Required Reason Enforcement

*For any* status transition that requires a reason field (rejection, reassignment, cancellation), the operation SHALL fail if the reason field is missing or has length less than 10 characters.

**Validates: Requirements 3.3, 4.2, 7.2, 7.5, 9.2, 9.3, 9.5, 9.7, 9.8, 13.5, 13.6**

### Property 6: Audit Completeness

*For any* successful task creation, status transition, or reassignment, entries SHALL be created in both task_history and audit_logs tables.

**Validates: Requirements 1.14, 1.18, 6.5, 6.6, 7.7, 7.8, 8.7, 8.8, 12.1, 12.2, 12.3, 12.4, 12.6, 12.7**

### Property 7: Final State Immutability

*For any* task with status Completed or Cancelled, no status transition SHALL be permitted to any other status.

**Validates: Requirements 4.3, 9.10, 13.10**

### Property 8: Deadline Constraint

*For any* task creation request, the task_deadline SHALL be strictly greater than the current timestamp.

**Validates: Requirements 1.6, 13.7**

### Property 9: Coordinator Role Validation

*For any* task assignment or reassignment, the assigned_coordinator_id SHALL reference a user with role FIELD_COORDINATOR.

**Validates: Requirements 1.4, 1.15, 3.2, 20.2**

### Property 10: Active User Requirement

*For any* task assignment or reassignment, the assigned_coordinator_id SHALL reference a user with is_active = true.

**Validates: Requirements 1.16, 3.4, 20.3**

---

## Implementation Plan

### Phase 1: Database Foundation (1-2 days)
1. Create migration file (004_task_assignment.sql)
2. Add enum types
3. Create tables with constraints and indexes
4. Add updated_at trigger
5. Test migration idempotency
6. Verify constraints with sample data

### Phase 2: Backend Core (3-4 days)
1. Create module structure (src/modules/tasks/)
2. Implement validation schemas
3. Implement state machine logic
4. Implement helper functions
5. Write unit tests for state machine and helpers
6. Implement Admin task routes (create, list, detail, reassign, cancel, history)
7. Implement Field Coordinator routes (list, detail, accept, reject, start, complete)
8. Register routes in app.ts
9. Write integration tests

### Phase 3: Frontend Foundation (2-3 days)
1. Add task types to types.ts
2. Implement API client methods
3. Implement mock data for development
4. Create reusable components (TaskStatusBadge, TaskPriorityBadge)
5. Implement TaskListTable component
6. Implement TaskActionDialog component

### Phase 4: Frontend Pages (3-4 days)
1. Implement AdminTaskManagementPage
2. Implement FieldCoordinatorTaskPage
3. Implement TaskDetailPage
4. Add navigation links to existing dashboards
5. Add task summary to existing dashboards
6. Implement filter components
7. Test UI flows

### Phase 5: Integration & Polish (2-3 days)
1. End-to-end testing of complete workflows
2. Error handling refinement
3. Loading states and error messages
4. Performance optimization (query tuning, indexes)
5. Accessibility compliance (WCAG AA)
6. Documentation updates
7. Demo preparation

### Total Estimated Time: 11-16 days

---

## Appendix: Example Queries

### Query: Get Overdue Tasks for Admin Dashboard

```sql
SELECT 
  t.task_id,
  t.task_title,
  t.task_priority,
  t.task_status,
  t.task_deadline,
  t.assigned_coordinator_id,
  u.full_name AS coordinator_name,
  s.school_name,
  (now() - t.task_deadline) AS overdue_duration
FROM tasks t
LEFT JOIN users u ON u.user_id = t.assigned_coordinator_id
LEFT JOIN schools s ON s.school_id = t.school_id
WHERE t.task_deadline < now()
  AND t.task_status NOT IN ('Completed', 'Cancelled')
ORDER BY t.task_deadline ASC;
```

### Query: Get Field Coordinator Task Summary

```sql
SELECT 
  task_status,
  COUNT(*) AS count
FROM tasks
WHERE assigned_coordinator_id = $1
GROUP BY task_status;
```

### Query: Get Task with Complete History

```sql
SELECT 
  t.*,
  u_coord.full_name AS coordinator_name,
  u_coord.email AS coordinator_email,
  u_creator.full_name AS creator_name,
  s.school_name,
  s.district,
  (
    SELECT json_agg(
      json_build_object(
        'history_id', h.history_id,
        'old_status', h.old_status,
        'new_status', h.new_status,
        'actor_name', u_actor.full_name,
        'action_type', h.action_type,
        'reason_text', h.reason_text,
        'action_timestamp', h.action_timestamp
      ) ORDER BY h.action_timestamp ASC
    )
    FROM task_history h
    LEFT JOIN users u_actor ON u_actor.user_id = h.actor_user_id
    WHERE h.task_id = t.task_id
  ) AS history
FROM tasks t
LEFT JOIN users u_coord ON u_coord.user_id = t.assigned_coordinator_id
LEFT JOIN users u_creator ON u_creator.user_id = t.created_by
LEFT JOIN schools s ON s.school_id = t.school_id
WHERE t.task_id = $1;
```

---

## End of Design Document
