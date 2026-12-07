/** Isolated fixture adapter. Session storage holds work orders, never credentials. */
import { getAccessToken, getCurrentUser } from './session';
import {
  approveChangeOrder,
  assertChangePermission,
  buildChangePlan,
  type ChangeOrder,
  type ChangeOrderScope,
  type ChangePrincipal,
  type ChangeSubmitInput,
  ChangeWorkflowError,
  cancelChangeOrder,
  canReadChangeOrder,
  completeTaskStage,
  createChangeOrder,
  createOrderTask,
  intentPresets,
  interruptRunningOrder,
  reconcileChangeOrder,
  returnChangeOrder,
  startChangeOrder,
  statusLabels,
} from './change-workflow';

export type ChangeWorkspace = { orders: ChangeOrder[]; notice?: string };
export type ExecutionOutcome = 'success' | 'failure' | 'unknown';
const version = 1;
const prefix = 'motor:firemon:change-workspace:v1:user:';
const records = new Map<number, ChangeWorkspace>();
const generations = new Map<number, number>();
const authorizedScopes = new Map<number, ChangeOrderScope>();
const listeners = new Map<number, Set<() => void>>();
const now = () => new Date().toISOString();
const storageKey = (id: number) => `${prefix}${id}`;
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown): value is string => typeof value === 'string';
const date = (value: unknown): value is string =>
  text(value) && Number.isFinite(Date.parse(value));
const actorShape = (value: unknown, actorId: number) =>
  isRecord(value) &&
  value.id === actorId &&
  text(value.name) &&
  text(value.username);
const validStage = (value: unknown) =>
  isRecord(value) &&
  ['precheck', 'apply', 'verify'].includes(String(value.key)) &&
  ['pending', 'running', 'succeeded', 'failed', 'unknown'].includes(
    String(value.status),
  ) &&
  text(value.label) &&
  (value.startedAt === undefined || date(value.startedAt)) &&
  (value.finishedAt === undefined || date(value.finishedAt)) &&
  (value.detail === undefined || text(value.detail));

/** Reject malformed records before exposing them to page components. */
export function decodeChangeWorkspace(
  raw: unknown,
  actorId: number,
): ChangeWorkspace | undefined {
  if (
    !isRecord(raw) ||
    raw.version !== version ||
    raw.actorId !== actorId ||
    !Array.isArray(raw.orders) ||
    raw.orders.length > 200
  )
    return undefined;
  const seen = new Set<string>();
  const requests = new Set<string>();
  for (const value of raw.orders) {
    if (
      !isRecord(value) ||
      !text(value.id) ||
      seen.has(value.id) ||
      !text(value.number) ||
      !text(value.title) ||
      !actorShape(value.requester, actorId) ||
      !text(value.status) ||
      !Object.hasOwn(statusLabels, value.status) ||
      !date(value.submittedAt) ||
      !date(value.updatedAt) ||
      !Number.isSafeInteger(value.revision) ||
      Number(value.revision) < 1 ||
      !text(value.requestKey) ||
      requests.has(value.requestKey) ||
      (value.sourceOrderId !== undefined && !text(value.sourceOrderId)) ||
      !isRecord(value.intent) ||
      !['source', 'destination', 'service', 'reason'].every((key) =>
        text((value.intent as Record<string, unknown>)[key]),
      ) ||
      !isRecord(value.plan) ||
      !Array.isArray(value.tasks) ||
      !Array.isArray(value.events)
    )
      return undefined;
    seen.add(value.id);
    requests.add(value.requestKey);
    try {
      const expected = buildChangePlan(
        {
          title: value.title,
          requestKey: value.requestKey,
          intent: value.intent as ChangeSubmitInput['intent'],
          instanceId: Number(value.plan.instanceId),
          snapshotId: Number(value.plan.snapshotId),
          ...(value.traffic
            ? { traffic: value.traffic as ChangeSubmitInput['traffic'] }
            : {}),
        },
        value.id,
      );
      if (
        !Object.entries(expected).every(
          ([key, expectedValue]) =>
            JSON.stringify((value.plan as Record<string, unknown>)[key]) ===
            JSON.stringify(expectedValue),
        )
      )
        return undefined;
    } catch {
      return undefined;
    }
    if (
      value.approval !== undefined &&
      (!isRecord(value.approval) ||
        !actorShape(value.approval.actor, actorId) ||
        !date(value.approval.at) ||
        !text(value.approval.comment) ||
        value.approval.revision !== value.revision ||
        value.approval.planDigest !== value.plan.digest)
    )
      return undefined;
    if (
      ['queued', 'running', 'succeeded', 'failed', 'unknown'].includes(
        value.status,
      ) &&
      (!value.approval || value.tasks.length !== 1)
    )
      return undefined;
    if (
      ['pending_approval', 'returned'].includes(value.status) &&
      (value.approval || value.tasks.length)
    )
      return undefined;
    if (value.tasks.length > 1) return undefined;
    for (const task of value.tasks) {
      if (
        !isRecord(task) ||
        task.id !==
          `${value.id}:target:${value.plan.instanceId}:${value.plan.context}` ||
        task.orderId !== value.id ||
        task.instanceId !== value.plan.instanceId ||
        task.deviceName !== value.plan.deviceName ||
        task.context !== value.plan.context ||
        task.member !== value.plan.member ||
        task.haPeer !== value.plan.haPeer ||
        ![
          'queued',
          'running',
          'succeeded',
          'failed',
          'unknown',
          'cancelled',
        ].includes(String(task.status)) ||
        !['precheck', 'apply', 'verify'].includes(String(task.stage)) ||
        !Number.isSafeInteger(task.attempt) ||
        Number(task.attempt) < 0 ||
        !Array.isArray(task.stages) ||
        task.stages.length !== 3 ||
        !task.stages.every(validStage) ||
        task.stages.map((stage) => stage.key).join(',') !==
          'precheck,apply,verify' ||
        !Array.isArray(task.logs) ||
        (task.error !== undefined && !text(task.error))
      )
        return undefined;
      if (task.status !== value.status) return undefined;
      const stageIndex = task.stages.findIndex(
        (stage) => stage.key === task.stage,
      );
      if (
        task.status === 'queued' &&
        (task.stage !== 'precheck' ||
          task.stages.some((stage) => stage.status !== 'pending'))
      )
        return undefined;
      if (
        task.status === 'running' &&
        (stageIndex < 0 ||
          task.stages[stageIndex].status !== 'running' ||
          task.stages
            .slice(0, stageIndex)
            .some((stage) => stage.status !== 'succeeded') ||
          task.stages
            .slice(stageIndex + 1)
            .some((stage) => stage.status !== 'pending'))
      )
        return undefined;
      if (
        task.status === 'failed' &&
        (task.stage !== 'precheck' ||
          task.stages[0].status !== 'failed' ||
          task.stages[1].status !== 'pending' ||
          task.stages[2].status !== 'pending')
      )
        return undefined;
      if (
        task.status === 'unknown' &&
        (stageIndex < 1 ||
          task.stages[stageIndex].status !== 'unknown' ||
          task.stages
            .slice(0, stageIndex)
            .some((stage) => stage.status !== 'succeeded') ||
          task.stages
            .slice(stageIndex + 1)
            .some((stage) => stage.status !== 'pending'))
      )
        return undefined;
      if (
        value.status === 'succeeded' &&
        (task.status !== 'succeeded' ||
          task.stages.some((stage) => stage.status !== 'succeeded'))
      )
        return undefined;
      for (const log of task.logs)
        if (
          !isRecord(log) ||
          !text(log.id) ||
          !date(log.at) ||
          !['precheck', 'apply', 'verify'].includes(String(log.stage)) ||
          !['info', 'success', 'error', 'warning'].includes(
            String(log.level),
          ) ||
          !text(log.message) ||
          (log.attempt !== undefined &&
            (!Number.isSafeInteger(log.attempt) ||
              Number(log.attempt) < 1 ||
              Number(log.attempt) > Number(task.attempt)))
        )
          return undefined;
    }
    for (const event of value.events)
      if (
        !isRecord(event) ||
        !['id', 'type', 'title', 'detail', 'actorName'].every((key) =>
          text(event[key]),
        ) ||
        !date(event.at)
      )
        return undefined;
  }
  return { orders: structuredClone(raw.orders) as ChangeOrder[] };
}
function seed(actor: ChangePrincipal): ChangeWorkspace {
  // Preloaded examples are data, not actions performed with elevated permissions.
  const { id: actorId, name, username } = actor;
  const requester = { id: actorId, name, username };
  const orders = intentPresets.slice(1).map((preset, index): ChangeOrder => {
    const at = `2026-12-07T0${index + 2}:15:00.000Z`;
    const { source, destination, service, reason } = preset;
    const id = `sample-${actorId}-${preset.key}`;
    const input = {
      title: preset.title,
      intent: { source, destination, service, reason },
      requestKey: `sample-${actorId}-${preset.key}`,
      instanceId: 101,
      snapshotId: 7001,
    };
    const plan = buildChangePlan(input, id);
    const order: ChangeOrder = {
      id,
      number: `FM-20261207-U${actorId}-SAMPLE0${index + 1}`,
      title: preset.title,
      requester,
      status: 'queued',
      submittedAt: at,
      updatedAt: at,
      revision: 1,
      requestKey: input.requestKey,
      intent: input.intent,
      plan,
      approval: {
        actor: { ...requester, name: '示例记录' },
        at,
        comment: '预置示例确认记录，用于评审独立工单队列。',
        revision: 1,
        planDigest: plan.digest,
      },
      tasks: [],
      events: [
        {
          id: `${id}:event:1`,
          at,
          type: 'sample',
          title: '预置工单样例',
          detail: '预置确认与队列数据，不代表登录用户执行过真实审批或下发。',
          actorName: '示例记录',
        },
      ],
    };
    return { ...order, tasks: [createOrderTask(order)] };
  });
  return { orders };
}
function persist(
  actorId: number,
  workspace: ChangeWorkspace,
  requirePersistence = false,
) {
  try {
    sessionStorage.setItem(
      storageKey(actorId),
      JSON.stringify({ version, actorId, orders: workspace.orders }),
    );
  } catch {
    if (requirePersistence)
      throw new ChangeWorkflowError(
        'storage_unavailable',
        '浏览器未能保存该条工单，请释放会话存储空间后重试；该条未标记成功。',
      );
    workspace.notice =
      '当前浏览器无法保存工单状态；本次操作仅保留在当前页面会话，请勿刷新。';
  }
}
function emit(_actorId: number) {
  // Every subscriber rebuilds its own authorized view; an all-scope cache can observe owner updates.
  for (const bucket of listeners.values())
    for (const listener of bucket) listener();
}
function load(actor: ChangePrincipal): ChangeWorkspace {
  const cached = records.get(actor.id);
  if (cached) return cached;
  let workspace: ChangeWorkspace | undefined;
  try {
    const saved = sessionStorage.getItem(storageKey(actor.id));
    if (saved) {
      workspace = decodeChangeWorkspace(JSON.parse(saved), actor.id);
      if (!workspace)
        workspace = {
          ...seed(actor),
          notice: '保存的演示工单格式已失效，已恢复预置样例。',
        };
    }
  } catch {
    workspace = {
      ...seed(actor),
      notice: '无法读取保存的演示工单，已恢复预置样例。',
    };
  }
  workspace ??= seed(actor);
  workspace.orders = workspace.orders.map((order) =>
    interruptRunningOrder(order, now()),
  );
  records.set(actor.id, workspace);
  persist(actor.id, workspace);
  return workspace;
}
const examplePrincipals: ChangePrincipal[] = [
  {
    id: 1,
    name: '林辰',
    username: 'admin',
    permissions: [],
    changeOrderScope: 'all',
  },
  {
    id: 2,
    name: '陈悦',
    username: 'netops',
    permissions: [],
    changeOrderScope: 'own',
  },
];
function loadPartitions(actor: ChangePrincipal) {
  load(actor);
  for (const example of examplePrincipals)
    if (example.id !== actor.id) load(example);
  // This enumeration is used for an authorized aggregate view or an internal target lock only.
  try {
    const keys = Array.from({ length: sessionStorage.length }, (_, index) =>
      sessionStorage.key(index),
    );
    for (const key of keys) {
      if (!key?.startsWith(prefix)) continue;
      const ownerId = Number(key.slice(prefix.length));
      if (
        !Number.isSafeInteger(ownerId) ||
        ownerId <= 0 ||
        records.has(ownerId)
      )
        continue;
      const raw = sessionStorage.getItem(key);
      if (!raw) continue;
      const workspace = decodeChangeWorkspace(JSON.parse(raw), ownerId);
      if (!workspace) continue;
      workspace.orders = workspace.orders.map((order) =>
        interruptRunningOrder(order, now()),
      );
      records.set(ownerId, workspace);
      persist(ownerId, workspace);
    }
  } catch {
    /* Invalid foreign partitions never become visible records. */
  }
}
function snapshot(
  actorId: number,
  requestedScope: ChangeOrderScope = 'own',
): ChangeWorkspace {
  const scope: ChangeOrderScope =
    requestedScope === 'all' && authorizedScopes.get(actorId) === 'all'
      ? 'all'
      : 'own';
  const workspaces =
    scope === 'all'
      ? [...records.values()]
      : [records.get(actorId)].filter((value): value is ChangeWorkspace =>
          Boolean(value),
        );
  const principal = { id: actorId, changeOrderScope: scope };
  const orders = workspaces
    .flatMap((workspace) => workspace.orders)
    .filter((order) => canReadChangeOrder(order, principal));
  const notice = workspaces.find((workspace) => workspace.notice)?.notice;
  return structuredClone({ orders, ...(notice ? { notice } : {}) });
}
export function getCachedChangeWorkspace(
  actorId: number,
  scope: ChangeOrderScope = 'own',
) {
  return snapshot(actorId, scope);
}
export function subscribeChangeWorkspace(
  actorId: number,
  listener: () => void,
) {
  const bucket = listeners.get(actorId) ?? new Set<() => void>();
  bucket.add(listener);
  listeners.set(actorId, bucket);
  return () => {
    bucket.delete(listener);
    if (!bucket.size) listeners.delete(actorId);
  };
}
export function clearChangeWorkspace(actorId?: number) {
  const ids =
    actorId === undefined
      ? [...new Set([...records.keys(), ...generations.keys()])]
      : [actorId];
  for (const id of ids) {
    generations.set(id, (generations.get(id) ?? 0) + 1);
    records.delete(id);
    authorizedScopes.delete(id);
    try {
      sessionStorage.removeItem(storageKey(id));
    } catch {
      /* No persisted copy is accessible. */
    }
    emit(id);
  }
  if (actorId === undefined) {
    try {
      const keys = Array.from({ length: sessionStorage.length }, (_, i) =>
        sessionStorage.key(i),
      );
      for (const key of keys)
        if (key?.startsWith(prefix)) sessionStorage.removeItem(key);
    } catch {
      /* Memory is still cleared even when browser storage is unavailable. */
    }
  }
}
async function authenticated(expectedActorId: number) {
  const token = getAccessToken();
  const actor = await getCurrentUser();
  if (!token || actor.id !== expectedActorId || getAccessToken() !== token)
    throw new ChangeWorkflowError(
      'session_changed',
      '登录状态已变化，请重新打开工单。',
    );
  return { actor, token, generation: generations.get(actor.id) ?? 0 };
}
function assertActive(context: Awaited<ReturnType<typeof authenticated>>) {
  if (
    getAccessToken() !== context.token ||
    (generations.get(context.actor.id) ?? 0) !== context.generation
  )
    throw new ChangeWorkflowError(
      'session_changed',
      '登录状态已变化，旧任务不会写入新会话。',
    );
}
export async function listChangeOrders(
  actorId: number,
  requestedScope?: ChangeOrderScope,
): Promise<ChangeWorkspace> {
  const context = await authenticated(actorId);
  assertChangePermission(context.actor, 'network:deploy:list');
  assertChangePermission(context.actor, 'network:deploy:query');
  const scope = context.actor.changeOrderScope === 'all' ? 'all' : 'own';
  authorizedScopes.set(actorId, scope);
  const effectiveScope = requestedScope === 'own' ? 'own' : scope;
  if (effectiveScope === 'all') loadPartitions(context.actor);
  else load(context.actor);
  assertActive(context);
  return snapshot(actorId, effectiveScope);
}
function replace(actorId: number, order: ChangeOrder) {
  const workspace = records.get(actorId);
  if (!workspace)
    throw new ChangeWorkflowError('workspace_missing', '当前工单会话已失效。');
  const index = workspace.orders.findIndex((item) => item.id === order.id);
  const orders = [...workspace.orders];
  if (index < 0) orders.unshift(order);
  else orders[index] = order;
  const next = { ...workspace, orders };
  persist(actorId, next, Boolean(order.traffic));
  records.set(actorId, next);
  emit(actorId);
  return structuredClone(order);
}
function getOrder(actor: ChangePrincipal, id: string): ChangeOrder {
  const workspaces =
    actor.changeOrderScope === 'all'
      ? [...records.values()]
      : [records.get(actor.id)].filter((value): value is ChangeWorkspace =>
          Boolean(value),
        );
  const order = workspaces
    .flatMap((workspace) => workspace.orders)
    .find((item) => item.id === id && canReadChangeOrder(item, actor));
  if (!order)
    throw new ChangeWorkflowError(
      'not_found',
      '该工单不存在或不在当前用户可见范围内。',
    );
  return order;
}
export async function submitChangeOrder(
  actorId: number,
  input: ChangeSubmitInput,
): Promise<ChangeOrder> {
  const context = await authenticated(actorId);
  const workspace = load(context.actor);
  const order = createChangeOrder(
    workspace.orders,
    context.actor,
    input,
    crypto.randomUUID(),
    now(),
  );
  assertActive(context);
  return replace(actorId, order);
}
async function mutate(
  actorId: number,
  id: string,
  operation: (order: ChangeOrder, actor: ChangePrincipal) => ChangeOrder,
) {
  const context = await authenticated(actorId);
  load(context.actor);
  if (context.actor.changeOrderScope === 'all') loadPartitions(context.actor);
  const order = operation(getOrder(context.actor, id), context.actor);
  assertActive(context);
  return replace(actorId, order);
}
export const confirmChangeOrder = (
  actorId: number,
  id: string,
  comment: string,
) =>
  mutate(actorId, id, (order, actor) =>
    approveChangeOrder(order, actor, comment, now()),
  );
export const sendBackChangeOrder = (
  actorId: number,
  id: string,
  reason: string,
) =>
  mutate(actorId, id, (order, actor) =>
    returnChangeOrder(order, actor, reason, now()),
  );
export const cancelQueuedChangeOrder = (actorId: number, id: string) =>
  mutate(actorId, id, (order, actor) => cancelChangeOrder(order, actor, now()));
export const reconcileUnknownChangeOrder = (actorId: number, id: string) =>
  mutate(actorId, id, (order, actor) =>
    reconcileChangeOrder(order, actor, now(), {
      source: 'fixture-readback',
      planDigest: order.plan.digest,
      instanceId: order.plan.instanceId,
      context: order.plan.context,
      matched: true,
      observedAt: now(),
    }),
  );
const pause = () => new Promise((resolve) => setTimeout(resolve, 700));
export async function executeChangeOrder(
  actorId: number,
  id: string,
  outcome: ExecutionOutcome = 'success',
  retry = false,
): Promise<ChangeOrder> {
  const context = await authenticated(actorId);
  loadPartitions(context.actor);
  const allOrders = [...records.values()].flatMap(
    (workspace) => workspace.orders,
  );
  let order = startChangeOrder(
    getOrder(context.actor, id),
    context.actor,
    allOrders,
    now(),
    retry,
  );
  assertActive(context);
  replace(actorId, order);
  // Each asynchronous continuation re-reads only its own order and checks the session generation.
  const taskIds = order.tasks
    .filter((task) => task.status === 'running')
    .map((task) => task.id);
  for (const taskId of taskIds) {
    while (true) {
      await pause();
      assertActive(context);
      order = getOrder(context.actor, id);
      const task = order.tasks.find((item) => item.id === taskId);
      if (task?.status !== 'running') break;
      const result =
        outcome === 'failure' && task.stage === 'precheck'
          ? 'failure'
          : outcome === 'unknown' && task.stage === 'apply'
            ? 'unknown'
            : 'success';
      order = completeTaskStage(order, taskId, result, now());
      replace(actorId, order);
      if (order.status !== 'running') break;
    }
  }
  return structuredClone(order);
}
