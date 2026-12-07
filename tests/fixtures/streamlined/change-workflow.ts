/** Pure work-order contracts for the isolated FireMon change-flow prototype. */
import { hasPermission } from '../../../src/utils/permission';
import {
  buildTrafficChangePlan,
  type TrafficOrderEvidence,
  type TrafficOrderInput,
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
export const intentPresets = [
  {
    key: 'health',
    title: '支付应用到数据库健康接口访问',
    source: '10.64.20.10',
    destination: '10.64.30.10',
    service: 'TCP/443',
    reason:
      '支付应用需要访问数据库节点的 HTTPS 健康接口，限定单台源主机和单台目的主机。',
  },
  {
    key: 'settlement',
    title: '结算应用访问数据库管理接口',
    source: '10.64.20.11',
    destination: '10.64.30.10',
    service: 'TCP/8443',
    reason: '结算应用需要调用数据库管理接口，限定 TCP/8443 和指定主机。',
  },
  {
    key: 'report',
    title: '报表应用访问数据库导出接口',
    source: '10.64.20.12',
    destination: '10.64.30.10',
    service: 'TCP/9443',
    reason: '报表应用通过专用导出接口读取已授权数据，限定 TCP/9443。',
  },
] as const;

export class ChangeWorkflowError extends Error {
  constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'ChangeWorkflowError';
  }
}
function fail(code: string, message: string): never {
  throw new ChangeWorkflowError(code, message);
}
export function assertChangePermission(actor: ChangePrincipal, key: string) {
  if (
    !Number.isSafeInteger(actor.id) ||
    actor.id <= 0 ||
    !hasPermission(actor.permissions, key)
  ) {
    fail('forbidden', '当前用户没有执行此操作的权限。');
  }
}
function authorize(
  order: ChangeOrder,
  actor: ChangePrincipal,
  permission: string,
) {
  assertChangePermission(actor, permission);
  if (!canManageChangeOrder(order, actor))
    fail('wrong_owner', '不能操作其他用户的演示工单。');
}
function identity(actor: ChangeActor): ChangeActor {
  return { id: actor.id, name: actor.name, username: actor.username };
}
function event(
  order: ChangeOrder,
  now: string,
  type: string,
  title: string,
  detail: string,
  actorName: string,
): OrderEvent {
  return {
    id: `${order.id}:event:${order.events.length + 1}`,
    at: now,
    type,
    title,
    detail,
    actorName,
  };
}
function addEvent(
  order: ChangeOrder,
  now: string,
  type: string,
  title: string,
  detail: string,
  actorName: string,
): ChangeOrder {
  return {
    ...order,
    updatedAt: now,
    events: [
      ...order.events,
      event(order, now, type, title, detail, actorName),
    ],
  };
}
export function isSupportedIntent(
  intent: Pick<ChangeIntent, 'source' | 'destination' | 'service'>,
) {
  return intentPresets.some(
    (preset) =>
      preset.source === intent.source &&
      preset.destination === intent.destination &&
      preset.service === intent.service,
  );
}
function fingerprint(value: unknown): string {
  const text = JSON.stringify(value);
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1)
    hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
  return `fixture-v1-${(hash >>> 0).toString(16).padStart(8, '0')}`;
}
export function planDigest(
  plan: Omit<ChangePlan, 'digest'> | ChangePlan,
): string {
  const {
    instanceId,
    snapshotId,
    deviceName,
    context,
    member,
    haPeer,
    sourceZone,
    destinationZone,
    ruleName,
    commands,
    summary,
    traffic,
  } = plan;
  return fingerprint({
    instanceId,
    snapshotId,
    deviceName,
    context,
    member,
    haPeer,
    sourceZone,
    destinationZone,
    ruleName,
    commands,
    summary,
    ...(traffic ? { traffic } : {}),
  });
}
export function buildChangePlan(
  input: ChangeSubmitInput,
  orderId: string,
): ChangePlan {
  if (input.traffic) {
    const plan = buildTrafficChangePlan(input, orderId);
    return { ...plan, digest: planDigest(plan) };
  }
  if (input.instanceId !== 101 || input.snapshotId !== 7001)
    fail('uncovered_scope', '该实例或快照尚未载入本次设计样例。');
  if (!isSupportedIntent(input.intent))
    fail(
      'unverified_intent',
      '访问范围已变化，请重新分析；当前样例只覆盖三个预设意图。',
    );
  const suffix = orderId
    .replace(/[^A-Za-z0-9]/gu, '')
    .slice(-32)
    .toUpperCase();
  if (!suffix) fail('invalid_id', '工单标识无效。');
  const source = `FM_SRC_${suffix}`;
  const destination = `FM_DST_${suffix}`;
  const service = `FM_SVC_${suffix}`;
  const ruleName = `FM_ALLOW_${suffix}`;
  const port = input.intent.service.split('/')[1];
  const plan = {
    instanceId: input.instanceId,
    snapshotId: input.snapshotId,
    deviceName: '北京 · 生产边界 HA',
    context: 'vsys1',
    member: 'BJ-EDGE-FW01',
    haPeer: 'BJ-EDGE-FW02',
    sourceZone: 'APP',
    destinationZone: 'DATABASE',
    ruleName,
    commands: [
      `set address ${source} ip-netmask ${input.intent.source}/32`,
      `set address ${destination} ip-netmask ${input.intent.destination}/32`,
      `set service ${service} protocol tcp port ${port}`,
      `set rulebase security rules ${ruleName} from APP`,
      `set rulebase security rules ${ruleName} to DATABASE`,
      `set rulebase security rules ${ruleName} source ${source}`,
      `set rulebase security rules ${ruleName} destination ${destination}`,
      `set rulebase security rules ${ruleName} application any`,
      `set rulebase security rules ${ruleName} service ${service}`,
      `set rulebase security rules ${ruleName} action allow`,
      `set rulebase security rules ${ruleName} log-end yes`,
      `move rulebase security rules ${ruleName} before DEFAULT-DENY`,
    ],
    summary:
      '新增 2 个主机地址对象、1 个服务对象及 1 条精确允许规则；插入 DEFAULT-DENY 之前。',
  };
  return { ...plan, digest: planDigest(plan) };
}
export function createChangeOrder(
  orders: ChangeOrder[],
  actor: ChangePrincipal,
  input: ChangeSubmitInput,
  id: string,
  now: string,
): ChangeOrder {
  assertChangePermission(actor, 'network:deploy:create');
  assertChangePermission(actor, 'network:firemon:design');
  if (!input.requestKey.trim()) fail('required', '申请标识不能为空。');
  if (
    (input.title !== undefined && typeof input.title !== 'string') ||
    (input.intent.reason !== undefined &&
      typeof input.intent.reason !== 'string')
  )
    fail('invalid_metadata', '申请名称或备注格式无效。');
  const title = input.title?.trim() || defaultChangeTitle(input.intent);
  const intent: ChangeIntent = {
    ...input.intent,
    reason: input.intent.reason?.trim() ?? '',
  };
  if (title.length > 200 || intent.reason.length > 4096)
    fail('metadata_limit', '申请名称或备注过长。');
  const existing = orders.find(
    (order) =>
      order.requester.id === actor.id && order.requestKey === input.requestKey,
  );
  if (existing) {
    const same =
      existing.title === title &&
      JSON.stringify(existing.intent) === JSON.stringify(intent) &&
      existing.plan.instanceId === input.instanceId &&
      existing.plan.snapshotId === input.snapshotId &&
      existing.sourceOrderId === input.sourceOrderId &&
      JSON.stringify(existing.traffic) === JSON.stringify(input.traffic);
    if (!same)
      fail(
        'idempotency_conflict',
        '该申请标识已经提交，变更内容需要创建新的申请。',
      );
    return existing;
  }
  if (orders.some((order) => order.id === id))
    fail('duplicate_id', '工单标识已存在。');
  if (input.sourceOrderId) {
    const source = orders.find(
      (order) =>
        order.id === input.sourceOrderId && order.requester.id === actor.id,
    );
    if (source?.status !== 'returned')
      fail('invalid_source', '只有本人的已退回工单可以重新申请。');
  }
  const order: ChangeOrder = {
    id,
    number: `FM-${now.slice(0, 10).replaceAll('-', '')}-${id
      .replace(/[^A-Za-z0-9]/gu, '')
      .slice(-8)
      .toUpperCase()}`,
    title,
    requester: identity(actor),
    status: 'pending_approval',
    submittedAt: now,
    updatedAt: now,
    revision: 1,
    requestKey: input.requestKey,
    sourceOrderId: input.sourceOrderId,
    ...(input.traffic ? { traffic: structuredClone(input.traffic) } : {}),
    intent,
    plan: buildChangePlan(input, id),
    tasks: [],
    events: [],
  };
  return addEvent(
    order,
    now,
    'submitted',
    '已提交策略申请',
    '申请内容已冻结，等待当前用户确认后进入独立下发队列。',
    actor.name,
  );
}
export function createOrderTask(order: ChangeOrder): DeploymentTask {
  return {
    id: `${order.id}:target:${order.plan.instanceId}:${order.plan.context}`,
    orderId: order.id,
    instanceId: order.plan.instanceId,
    deviceName: order.plan.deviceName,
    context: order.plan.context,
    member: order.plan.member,
    haPeer: order.plan.haPeer,
    status: 'queued',
    stage: 'precheck',
    attempt: 0,
    stages: [
      { key: 'precheck', label: '执行前检查', status: 'pending' },
      { key: 'apply', label: '配置下发', status: 'pending' },
      { key: 'verify', label: '回读与 HA 校验', status: 'pending' },
    ],
    logs: [],
  };
}
function checkApproval(order: ChangeOrder) {
  if (
    !order.approval ||
    order.approval.revision !== order.revision ||
    order.approval.planDigest !== order.plan.digest ||
    order.plan.digest !== planDigest(order.plan)
  ) {
    fail('approval_stale', '计划与确认记录不一致，不能继续下发。');
  }
}
export function approveChangeOrder(
  order: ChangeOrder,
  actor: ChangePrincipal,
  comment: string,
  now: string,
): ChangeOrder {
  authorize(order, actor, 'network:deploy:approve');
  if (typeof comment !== 'string' || comment.length > 300)
    fail('invalid_comment', '确认备注格式无效或超过300字。');
  if (order.status === 'queued' && order.approval) {
    checkApproval(order);
    return order;
  }
  if (order.status !== 'pending_approval')
    fail('invalid_state', '当前工单已处理，请刷新后查看状态。');
  if (order.plan.digest !== planDigest(order.plan))
    fail('plan_changed', '计划内容已变化，请重新提交申请。');
  return addEvent(
    {
      ...order,
      status: 'queued',
      approval: {
        actor: identity(actor),
        at: now,
        comment: comment.trim(),
        revision: order.revision,
        planDigest: order.plan.digest,
      },
      tasks: [createOrderTask(order)],
    },
    now,
    'confirmed',
    '当前用户已确认',
    '本工单独立入队，仅创建一个逻辑防火墙执行任务；备用成员由回读阶段校验。',
    actor.name,
  );
}
export function returnChangeOrder(
  order: ChangeOrder,
  actor: ChangePrincipal,
  reason: string,
  now: string,
): ChangeOrder {
  authorize(order, actor, 'network:deploy:approve');
  if (order.status !== 'pending_approval')
    fail('invalid_state', '只有待确认工单可以退回。');
  if (!reason.trim()) fail('required_reason', '请填写退回原因。');
  return addEvent(
    { ...order, status: 'returned' },
    now,
    'returned',
    '申请已退回',
    reason.trim(),
    actor.name,
  );
}
export function cancelChangeOrder(
  order: ChangeOrder,
  actor: ChangePrincipal,
  now: string,
): ChangeOrder {
  authorize(order, actor, 'network:deploy:cancel');
  if (!['pending_approval', 'queued'].includes(order.status))
    fail(
      'invalid_state',
      '仅未执行的工单可取消；执行中或结果未明的任务需先核对。',
    );
  return addEvent(
    {
      ...order,
      status: 'cancelled',
      tasks: order.tasks.map((task) => ({ ...task, status: 'cancelled' })),
    },
    now,
    'cancelled',
    '工单已取消',
    '只取消本工单，其他工单的排队和执行状态不变。',
    actor.name,
  );
}
export function targetKey(
  task: Pick<DeploymentTask, 'instanceId' | 'context'>,
) {
  return `${task.instanceId}:${task.context}`;
}
export function canRetryTask(task: DeploymentTask) {
  return (
    task.status === 'failed' &&
    task.stages.find((stage) => stage.key === 'apply')?.status === 'pending'
  );
}
export function startChangeOrder(
  order: ChangeOrder,
  actor: ChangePrincipal,
  allOrders: ChangeOrder[],
  now: string,
  retry = false,
): ChangeOrder {
  authorize(
    order,
    actor,
    retry ? 'network:deploy:retry' : 'network:deploy:execute',
  );
  if (retry) assertChangePermission(actor, 'network:deploy:execute');
  checkApproval(order);
  if (retry ? order.status !== 'failed' : order.status !== 'queued')
    fail(
      'invalid_state',
      retry
        ? '只有执行前检查失败的工单可以重试。'
        : '只有已确认入队的工单可以开始执行。',
    );
  const candidates = order.tasks.filter((task) =>
    retry ? canRetryTask(task) : task.status === 'queued',
  );
  if (!candidates.length)
    fail('nothing_to_run', '没有可执行的任务；成功任务不会重复下发。');
  const keys = new Set(candidates.map(targetKey));
  if (
    allOrders.some(
      (other) =>
        other.id !== order.id &&
        other.tasks.some(
          (task) =>
            keys.has(targetKey(task)) &&
            ['running', 'unknown'].includes(task.status),
        ),
    )
  ) {
    fail(
      'target_busy',
      '该防火墙已有执行中或结果待核对的工单，请在其结束后再执行本工单。',
    );
  }
  const ids = new Set(candidates.map((task) => task.id));
  const tasks = order.tasks.map(
    (task): DeploymentTask =>
      ids.has(task.id)
        ? {
            ...task,
            status: 'running',
            stage: 'precheck',
            attempt: task.attempt + 1,
            error: undefined,
            stages: task.stages.map((stage) => ({
              key: stage.key,
              label: stage.label,
              status: stage.key === 'precheck' ? 'running' : 'pending',
              ...(stage.key === 'precheck' ? { startedAt: now } : {}),
            })),
            logs: [
              ...task.logs,
              {
                id: `${task.id}:log:${task.logs.length + 1}`,
                attempt: task.attempt + 1,
                at: now,
                stage: 'precheck',
                level: 'info',
                message: `第 ${task.attempt + 1} 次模拟执行：检查本工单确认版本、目标与样例基线。`,
              },
            ],
          }
        : task,
  );
  return addEvent(
    { ...order, status: 'running', tasks },
    now,
    retry ? 'retry' : 'started',
    retry ? '重试本工单失败任务' : '本工单开始执行',
    '执行作用域绑定工单与目标，其他工单保持原状态。',
    actor.name,
  );
}
function summarizeTaskState(tasks: DeploymentTask[]): ChangeStatus {
  if (tasks.some((task) => task.status === 'running')) return 'running';
  if (tasks.some((task) => task.status === 'unknown')) return 'unknown';
  if (tasks.some((task) => task.status === 'failed')) return 'failed';
  if (tasks.every((task) => task.status === 'succeeded')) return 'succeeded';
  return 'queued';
}
export function completeTaskStage(
  order: ChangeOrder,
  taskId: string,
  outcome: 'success' | 'failure' | 'unknown',
  now: string,
): ChangeOrder {
  if (order.status !== 'running')
    fail('invalid_state', '当前工单没有运行中的任务。');
  const task = order.tasks.find(
    (item) => item.id === taskId && item.orderId === order.id,
  );
  if (task?.status !== 'running')
    fail('wrong_task', '任务不属于当前运行中的工单。');
  const index = task.stages.findIndex((stage) => stage.key === task.stage);
  if (
    index < 0 ||
    task.stages[index].status !== 'running' ||
    task.stages.slice(0, index).some((stage) => stage.status !== 'succeeded')
  )
    fail('invalid_stage', '阶段顺序不完整，不能跳过检查或回读验证。');
  if (outcome === 'unknown' && task.stage === 'precheck')
    fail('unsafe_unknown', '检查阶段未发送配置，不能据此推断已执行。');
  if (outcome === 'failure' && task.stage !== 'precheck')
    fail(
      'unsafe_failure',
      '写入后的结果不能按未执行失败处理，应转为结果待核对。',
    );
  const detail =
    outcome === 'failure'
      ? '执行前检查失败，未发送配置；检查连接状态后可重试本工单。'
      : outcome === 'unknown'
        ? '设备回执未确定，可能已经执行；先核对实际配置，禁止直接重放。'
        : task.stage === 'precheck'
          ? '演示检查通过：确认版本、计划摘要与逻辑目标一致；未运行真实设备基线检查。'
          : task.stage === 'apply'
            ? '模拟配置写入完成，等待样例回读验证。'
            : '样例回读匹配：规则、对象及相对顺序一致，模拟 HA 同步校验通过。';
  const stages = task.stages.map(
    (stage, i): TaskStage =>
      i === index
        ? {
            ...stage,
            status:
              outcome === 'success'
                ? 'succeeded'
                : outcome === 'failure'
                  ? 'failed'
                  : 'unknown',
            finishedAt: now,
            detail,
          }
        : outcome === 'success' && i === index + 1
          ? { ...stage, status: 'running', startedAt: now }
          : stage,
  );
  const complete = outcome === 'success' && index === task.stages.length - 1;
  const next: DeploymentTask = {
    ...task,
    stages,
    stage:
      outcome === 'success' && !complete ? stages[index + 1].key : task.stage,
    status:
      outcome === 'success'
        ? complete
          ? 'succeeded'
          : 'running'
        : outcome === 'failure'
          ? 'failed'
          : 'unknown',
    error: outcome === 'success' ? undefined : detail,
    logs: [
      ...task.logs,
      {
        id: `${task.id}:log:${task.logs.length + 1}`,
        attempt: task.attempt,
        at: now,
        stage: task.stage,
        level:
          outcome === 'success'
            ? 'success'
            : outcome === 'failure'
              ? 'error'
              : 'warning',
        message: detail,
      },
    ],
  };
  const tasks = order.tasks.map((item) => (item.id === taskId ? next : item));
  const status = summarizeTaskState(tasks);
  const updated = { ...order, tasks, status, updatedAt: now };
  return status === 'running'
    ? updated
    : addEvent(
        updated,
        now,
        status,
        status === 'succeeded'
          ? '本工单回读验证通过'
          : status === 'failed'
            ? '本工单执行前检查失败'
            : '本工单结果待核对',
        detail,
        '执行器',
      );
}
export type ReadbackEvidence = {
  source: 'fixture-readback';
  planDigest: string;
  instanceId: number;
  context: string;
  matched: boolean;
  observedAt: string;
};
export function reconcileChangeOrder(
  order: ChangeOrder,
  actor: ChangePrincipal,
  now: string,
  evidence: ReadbackEvidence,
): ChangeOrder {
  authorize(order, actor, 'network:deploy:execute');
  checkApproval(order);
  if (order.status !== 'unknown')
    fail('invalid_state', '只有结果待核对的工单需要核对。');
  if (
    evidence?.source !== 'fixture-readback' ||
    !evidence.matched ||
    evidence.planDigest !== order.plan.digest ||
    evidence.instanceId !== order.plan.instanceId ||
    evidence.context !== order.plan.context ||
    !Number.isFinite(Date.parse(evidence.observedAt))
  ) {
    fail(
      'insufficient_evidence',
      '回读证据不足或与本工单不一致，保持结果待核对状态。',
    );
  }
  if (
    order.tasks.some(
      (task) =>
        task.status === 'unknown' &&
        (task.stage === 'precheck' ||
          task.stages[0].status !== 'succeeded' ||
          task.stages[1].status === 'pending'),
    )
  ) {
    fail('not_applied', '没有配置执行证据，不能把未执行任务标记为成功。');
  }
  const tasks = order.tasks.map(
    (task): DeploymentTask =>
      task.status !== 'unknown'
        ? task
        : {
            ...task,
            status: 'succeeded',
            stage: 'verify',
            error: undefined,
            stages: task.stages.map((stage) => ({
              ...stage,
              status: 'succeeded',
              finishedAt: now,
              detail:
                stage.status === 'succeeded'
                  ? stage.detail
                  : `样例回读证据 ${evidence.observedAt}：配置与本工单已确认计划一致；未重新下发。`,
            })),
            logs: [
              ...task.logs,
              {
                id: `${task.id}:log:${task.logs.length + 1}`,
                attempt: task.attempt,
                at: now,
                stage: 'verify',
                level: 'success',
                message:
                  '显式核对样例：目标配置、规则顺序与 HA 同步一致，无重新下发。',
              },
            ],
          },
  );
  return addEvent(
    { ...order, tasks, status: summarizeTaskState(tasks) },
    now,
    'reconciled',
    '结果已核对',
    '本地样例回读确认已执行；保留原不确定回执与核对记录，未重放配置。',
    actor.name,
  );
}
export function interruptRunningOrder(
  order: ChangeOrder,
  now: string,
): ChangeOrder {
  if (order.status !== 'running') return order;
  const tasks = order.tasks.map((task): DeploymentTask => {
    if (task.status !== 'running') return task;
    const noWrite = task.stage === 'precheck';
    const message = noWrite
      ? '检查会话已中断，尚未发送配置，可显式重试本工单。'
      : '执行会话已中断，写入结果待核对，禁止自动重放。';
    return {
      ...task,
      status: noWrite ? 'failed' : 'unknown',
      error: message,
      stages: task.stages.map((stage) =>
        stage.status === 'running'
          ? {
              ...stage,
              status: noWrite ? 'failed' : 'unknown',
              finishedAt: now,
              detail: message,
            }
          : stage,
      ),
      logs: [
        ...task.logs,
        {
          id: `${task.id}:log:${task.logs.length + 1}`,
          attempt: task.attempt,
          at: now,
          stage: task.stage,
          level: 'warning',
          message,
        },
      ],
    };
  });
  return addEvent(
    { ...order, tasks, status: summarizeTaskState(tasks) },
    now,
    'interrupted',
    '执行会话中断',
    '工单按实际执行阶段恢复；未写入可显式重试，写入后结果未明先核对。',
    '执行器',
  );
}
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
