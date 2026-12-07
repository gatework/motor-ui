import type {
  TrafficOrderEvidence,
  TrafficOrderInput,
} from './traffic-change-plan';
export type ChangeActor = { id: number; name: string; username: string };
export type ChangeOrderScope = 'own' | 'all';
export type ChangePrincipal = ChangeActor & {
  permissions: string[];
  changeOrderScope?: ChangeOrderScope;
};
export function canReadChangeOrder(
  order: ChangeOrder,
  actor: Pick<ChangePrincipal, 'id' | 'changeOrderScope'>,
) {
  return order.requester.id === actor.id || actor.changeOrderScope === 'all';
}
export function canManageChangeOrder(
  order: ChangeOrder,
  actor: Pick<ChangePrincipal, 'id'>,
) {
  return order.requester.id === actor.id;
}
export type ChangeIntent = {
  source: string;
  destination: string;
  service: string;
  reason: string;
};
export type ChangeSubmitInput = {
  requestKey: string;
  title?: string;
  intent: Omit<ChangeIntent, 'reason'> & { reason?: string };
  instanceId: number;
  snapshotId: number;
  sourceOrderId?: string;
  traffic?: TrafficOrderInput;
};

/** A useful default label comes from the access itself, never invented business prose. */
export function defaultChangeTitle(
  intent: Pick<ChangeIntent, 'source' | 'destination' | 'service'>,
): string {
  const summary = (value: string) => {
    const values = value
      .trim()
      .split(/[\s,，;；]+/u)
      .filter(Boolean);
    const first = values[0] ?? '—';
    return values.length > 1 ? `${first} 等 ${values.length} 项` : first;
  };
  return `${summary(intent.source)} → ${summary(intent.destination)} · ${summary(intent.service)}`;
}
export type ChangeStatus =
  | 'pending_approval'
  | 'queued'
  | 'running'
  | 'succeeded'
  | 'failed'
  | 'unknown'
  | 'returned'
  | 'cancelled';
export type TaskStatus =
  | 'queued'
  | 'running'
  | 'succeeded'
  | 'failed'
  | 'unknown'
  | 'cancelled';
export type TaskStageKey = 'precheck' | 'apply' | 'verify';
export type StageStatus =
  | 'pending'
  | 'running'
  | 'succeeded'
  | 'failed'
  | 'unknown';
export type TaskStage = {
  key: TaskStageKey;
  label: string;
  status: StageStatus;
  startedAt?: string;
  finishedAt?: string;
  detail?: string;
};
export type TaskLog = {
  attempt?: number;
  id: string;
  at: string;
  stage: TaskStageKey;
  level: 'info' | 'success' | 'error' | 'warning';
  message: string;
};
export type DeploymentTask = {
  id: string;
  orderId: string;
  instanceId: number;
  deviceName: string;
  context: string;
  member: string;
  haPeer: string;
  status: TaskStatus;
  stage: TaskStageKey;
  attempt: number;
  stages: TaskStage[];
  logs: TaskLog[];
  error?: string;
};
export type ChangePlan = {
  instanceId: number;
  snapshotId: number;
  deviceName: string;
  context: string;
  member: string;
  haPeer: string;
  sourceZone: string;
  destinationZone: string;
  ruleName: string;
  commands: string[];
  summary: string;
  traffic?: TrafficOrderEvidence;
  /** Stable fixture fingerprint, not a cryptographic authorization signature. */
  digest: string;
};
export type OrderEvent = {
  id: string;
  at: string;
  type: string;
  title: string;
  detail: string;
  actorName: string;
};
export type ChangeOrder = {
  id: string;
  number: string;
  batchId?: string;
  rowKey?: string;
  lastEditorId?: number;
  executionEnabled?: boolean;
  canRetry?: boolean;
  canReconcile?: boolean;
  retryOfId?: string;
  windowStart?: string;
  windowEnd?: string;
  title: string;
  requester: ChangeActor;
  status: ChangeStatus;
  submittedAt: string;
  updatedAt: string;
  revision: number;
  requestKey: string;
  sourceOrderId?: string;
  traffic?: TrafficOrderInput;
  intent: ChangeIntent;
  plan: ChangePlan;
  approval?: {
    actor: ChangeActor;
    at: string;
    comment: string;
    revision: number;
    planDigest: string;
  };
  tasks: DeploymentTask[];
  events: OrderEvent[];
};

export const statusLabels: Record<ChangeStatus, string> = {
  pending_approval: '待确认',
  queued: '已确认 · 待下发',
  running: '执行中',
  succeeded: '验证通过',
  failed: '检查失败',
  unknown: '结果待核对',
  returned: '已退回',
  cancelled: '已取消',
};
export const statusColors: Record<ChangeStatus, string> = {
  pending_approval: 'gold',
  queued: 'blue',
  running: 'processing',
  succeeded: 'success',
  failed: 'error',
  unknown: 'warning',
  returned: 'orange',
  cancelled: 'default',
};
export const taskStatusLabels: Record<TaskStatus, string> = {
  queued: '待执行',
  running: '执行中',
  succeeded: '验证通过',
  failed: '检查失败',
  unknown: '结果待核对',
  cancelled: '已取消',
};
export function getOrderProgress(order: ChangeOrder): number {
  const stages = order.tasks.flatMap((task) => task.stages);
  return stages.length
    ? Math.round(
        (stages.filter((stage) => stage.status === 'succeeded').length /
          stages.length) *
          100,
      )
    : 0;
}
