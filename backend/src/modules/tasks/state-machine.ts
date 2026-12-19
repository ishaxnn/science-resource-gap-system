import { ApiError } from '../../shared/errors';

export type TaskStatus = 'Pending' | 'Accepted' | 'Rejected' | 'In_Progress' | 'Completed' | 'Cancelled';

export interface TaskTransition {
  from: TaskStatus;
  to: TaskStatus;
  requiresAdmin: boolean;
  requiresOwnership: boolean;
  requiresReason: boolean;
}

export const ALLOWED_TRANSITIONS: TaskTransition[] = [
  // Coordinator actions from Pending
  { from: 'Pending', to: 'Accepted', requiresAdmin: false, requiresOwnership: true, requiresReason: false },
  { from: 'Pending', to: 'Rejected', requiresAdmin: false, requiresOwnership: true, requiresReason: true },
  
  // Admin actions from Pending
  { from: 'Pending', to: 'Cancelled', requiresAdmin: true, requiresOwnership: false, requiresReason: true },
  
  // Coordinator actions from Accepted
  { from: 'Accepted', to: 'In_Progress', requiresAdmin: false, requiresOwnership: true, requiresReason: false },
  
  // Admin actions from Accepted
  { from: 'Accepted', to: 'Cancelled', requiresAdmin: true, requiresOwnership: false, requiresReason: true },
  
  // Coordinator actions from In_Progress
  { from: 'In_Progress', to: 'Completed', requiresAdmin: false, requiresOwnership: true, requiresReason: false },
  
  // Admin actions from In_Progress
  { from: 'In_Progress', to: 'Cancelled', requiresAdmin: true, requiresOwnership: false, requiresReason: true },
  
  // Admin reassignment from Rejected (special case - changes to Pending with new coordinator)
  { from: 'Rejected', to: 'Pending', requiresAdmin: true, requiresOwnership: false, requiresReason: true },
];

export function canTransition(currentStatus: TaskStatus, newStatus: TaskStatus): boolean {
  return ALLOWED_TRANSITIONS.some(t => t.from === currentStatus && t.to === newStatus);
}

export function validateTransition(
  currentStatus: TaskStatus,
  newStatus: TaskStatus,
  isAdmin: boolean,
  isOwner: boolean,
  hasReason: boolean
): void {
  const transition = ALLOWED_TRANSITIONS.find(t => t.from === currentStatus && t.to === newStatus);
  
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
      'Only administrators can perform this action.'
    );
  }
  
  if (transition.requiresOwnership && !isOwner) {
    throw new ApiError(
      403,
      'UNAUTHORIZED_TASK_ACCESS',
      'You can only modify tasks assigned to you.'
    );
  }
  
  if (transition.requiresReason && !hasReason) {
    throw new ApiError(
      400,
      'VALIDATION_ERROR',
      'A reason is required for this action.'
    );
  }
}
