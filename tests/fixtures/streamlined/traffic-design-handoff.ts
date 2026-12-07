/** Account-bound review drafts. Production replaces session storage with a scoped draft API. */
import { hasPermission } from '../../../src/utils/permission';
import { getAccessToken, getCurrentUser } from './session';
import {
  buildChangePlan,
  type ChangeSubmitInput,
  defaultChangeTitle,
} from './change-workflow';
import { listChangeOrders, submitChangeOrder } from './change-workflow-demo';
import {
  createTrafficDesignSelection,
  validateTrafficDesignSelection,
} from './traffic-batch';
import { trafficServiceInput } from '../../../src/services/motor/firemon/traffic-batch-input';
import type { TrafficDesignSelection } from '../../../src/services/motor/firemon/traffic-batch-types';

export type TrafficSubmission = {
  rowId: string;
  status: 'submitted' | 'failed';
  orderId?: string;
  orderNumber?: string;
  error?: string;
};
export type TrafficSubmissionMeta = { title?: string; reason?: string };

function submissionMeta(meta: TrafficSubmissionMeta) {
  if (
    (meta.title !== undefined && typeof meta.title !== 'string') ||
    (meta.reason !== undefined && typeof meta.reason !== 'string')
  )
    throw new Error('申请名称或备注格式无效。');
  const value = {
    title: meta.title?.trim() ?? '',
    reason: meta.reason?.trim() ?? '',
  };
  if (value.title.length > 160 || value.reason.length > 2000)
    throw new Error('申请名称最多160字，备注最多2000字。');
  return value;
}
export type TrafficDesignDraft = {
  version: 1;
  id: string;
  actorId: number;
  createdAt: string;
  selection: TrafficDesignSelection;
  sourceOrderId?: string;
  /** An approval return restores inputs only; it cannot submit historical acceptance. */
  restoreOnly?: boolean;
  submissionMeta?: { title: string; reason: string };
  submissions: TrafficSubmission[];
};
const prefix = 'motor:firemon:traffic-design:v3.2:';
const cache = new Map<string, TrafficDesignDraft>();
const running = new Map<string, Promise<TrafficDesignDraft>>();
let generation = 0;
const key = (actorId: number, id: string) => `${prefix}${actorId}:${id}`;
const clone = <T>(value: T): T => structuredClone(value);

async function principal(permission = 'network:firemon:design') {
  const token = getAccessToken();
  const actor = await getCurrentUser();
  if (!token || getAccessToken() !== token)
    throw new Error('登录状态已变化，请重新打开草稿。');
  if (!hasPermission(actor.permissions, permission))
    throw new Error('当前账号没有此操作权限。');
  return { actor, token };
}
function persist(draft: TrafficDesignDraft) {
  const raw = JSON.stringify(draft);
  if (raw.length > 2_000_000) throw new Error('草稿过大，请拆分需求后保存。');
  if (typeof sessionStorage !== 'undefined') {
    try {
      sessionStorage.setItem(key(draft.actorId, draft.id), raw);
    } catch {
      throw new Error(
        '浏览器未能保存设计草稿，请减少条数或释放会话存储空间后重试。',
      );
    }
  }
  cache.set(key(draft.actorId, draft.id), clone(draft));
}
function load(actorId: number, id: string): TrafficDesignDraft {
  if (!/^[a-zA-Z0-9-]{8,80}$/u.test(id)) throw new Error('设计草稿标识无效。');
  const cacheKey = key(actorId, id);
  let value: unknown = cache.get(cacheKey);
  if (!value && typeof sessionStorage !== 'undefined') {
    try {
      value = JSON.parse(sessionStorage.getItem(cacheKey) ?? 'null');
    } catch {
      throw new Error('草稿无法读取，请回到批量查询重新生成。');
    }
  }
  if (!value || typeof value !== 'object')
    throw new Error('草稿不存在，或不属于当前登录用户。');
  const draft = value as TrafficDesignDraft;
  if (
    draft.version !== 1 ||
    draft.actorId !== actorId ||
    draft.id !== id ||
    !Array.isArray(draft.submissions) ||
    (draft.sourceOrderId !== undefined &&
      (typeof draft.sourceOrderId !== 'string' ||
        !draft.sourceOrderId.trim() ||
        draft.sourceOrderId.length > 160)) ||
    (draft.restoreOnly !== undefined &&
      typeof draft.restoreOnly !== 'boolean') ||
    (draft.restoreOnly && !draft.sourceOrderId)
  )
    throw new Error('草稿结构或归属无效。');
  validateTrafficDesignSelection(draft.selection);
  for (const item of draft.submissions) {
    if (
      !draft.selection.selectedRowIds.includes(item.rowId) ||
      !['submitted', 'failed'].includes(item.status) ||
      (item.status === 'submitted' && (!item.orderId || !item.orderNumber))
    )
      throw new Error('草稿提交记录无效。');
  }
  return clone(draft);
}
async function validateSourceOrder(
  actorId: number,
  selection: TrafficDesignSelection,
  sourceOrderId?: string,
) {
  if (sourceOrderId === undefined) return;
  if (
    typeof sourceOrderId !== 'string' ||
    !sourceOrderId.trim() ||
    sourceOrderId.length > 160
  )
    throw new Error('来源工单标识无效。');
  const { orders } = await listChangeOrders(actorId, 'own');
  const source = orders.find((order) => order.id === sourceOrderId);
  if (
    source?.requester.id !== actorId ||
    source.status !== 'returned' ||
    !source.traffic
  )
    throw new Error('只有本人的已退回批量工单可以重新申请。');
  if (
    selection.sourceDraft.length !== 1 ||
    selection.selectedRowIds.length !== 1 ||
    selection.sourceDraft[0].id !== source.traffic.rowId ||
    selection.selectedRowIds[0] !== source.traffic.rowId ||
    selection.scope.instanceId !== source.traffic.selection.scope.instanceId ||
    selection.scope.snapshotId !== source.traffic.selection.scope.snapshotId ||
    selection.scope.context !== source.traffic.selection.scope.context
  )
    throw new Error('重新申请只允许恢复来源工单所属的一条需求与原设备快照。');
}
/** Clear the same demo lifecycle as work orders; production logout does not delete server records. */
export function clearTrafficDesignDrafts() {
  generation += 1;
  cache.clear();
  running.clear();
  if (typeof sessionStorage === 'undefined') return;
  try {
    const keys = Array.from({ length: sessionStorage.length }, (_, index) =>
      sessionStorage.key(index),
    );
    for (const value of keys)
      if (value?.startsWith(prefix)) sessionStorage.removeItem(value);
  } catch {
    // The memory copy and in-flight generation are still invalidated.
  }
}
async function reconcileSubmissions(draft: TrafficDesignDraft) {
  if (!draft.submissions.some((item) => item.status === 'submitted')) return;
  const { orders } = await listChangeOrders(draft.actorId, 'own');
  draft.submissions = draft.submissions.map((item) => {
    if (item.status !== 'submitted') return item;
    const found = orders.find(
      (order) =>
        order.id === item.orderId &&
        order.number === item.orderNumber &&
        order.requester.id === draft.actorId &&
        order.requestKey === `traffic:${draft.id}:${item.rowId}` &&
        order.traffic?.batchId === draft.id &&
        order.traffic.rowId === item.rowId,
    );
    return found
      ? item
      : {
          rowId: item.rowId,
          status: 'failed' as const,
          error: '对应工单已不在当前会话中，请重试该条申请。',
        };
  });
}
export async function saveTrafficDesignDraft(
  selection: TrafficDesignSelection,
  sourceOrderId?: string,
  options?: { restoreOnly?: boolean },
): Promise<string> {
  const { actor, token } = await principal();
  const currentGeneration = generation;
  validateTrafficDesignSelection(selection);
  await validateSourceOrder(actor.id, selection, sourceOrderId);
  if (options?.restoreOnly && !sourceOrderId)
    throw new Error('恢复草稿必须关联本人的退回工单。');
  if (getAccessToken() !== token || generation !== currentGeneration)
    throw new Error('登录状态已变化，请重新打开草稿。');
  const draft: TrafficDesignDraft = {
    version: 1,
    id: crypto.randomUUID(),
    actorId: actor.id,
    createdAt: new Date().toISOString(),
    selection: clone(selection),
    ...(sourceOrderId ? { sourceOrderId } : {}),
    ...(options?.restoreOnly ? { restoreOnly: true } : {}),
    submissions: [],
  };
  // Validate all command previews before navigating away from the query.
  for (const rowId of draft.restoreOnly ? [] : selection.selectedRowIds)
    buildChangePlan(
      trafficDraftInput(draft, rowId, {
        title: '批量策略设计',
        reason: '设计预览',
      }),
      `preview-${rowId.replace(/[^A-Za-z0-9]/gu, '').slice(-24) || 'row'}`,
    );
  persist(draft);
  return draft.id;
}
export async function getTrafficDesignDraft(
  id: string,
): Promise<TrafficDesignDraft> {
  const { actor, token } = await principal();
  const currentGeneration = generation;
  const draft = load(actor.id, id);
  await validateSourceOrder(actor.id, draft.selection, draft.sourceOrderId);
  await reconcileSubmissions(draft);
  if (getAccessToken() !== token || generation !== currentGeneration)
    throw new Error('登录状态已变化，请重新打开草稿。');
  persist(draft);
  return draft;
}
export function trafficDraftInput(
  draft: TrafficDesignDraft,
  rowId: string,
  meta: TrafficSubmissionMeta = {},
): ChangeSubmitInput {
  if (draft.restoreOnly)
    throw new Error(
      '退回需求必须先回到批量查询，重新分析、选择并接受变更后再申请。',
    );
  const row = draft.selection.sourceDraft.find((item) => item.id === rowId);
  const index = draft.selection.sourceDraft.findIndex(
    (item) => item.id === rowId,
  );
  if (!row || !draft.selection.selectedRowIds.includes(rowId))
    throw new Error('未选择该需求。');
  validateTrafficDesignSelection(draft.selection);
  const rowCandidates = draft.selection.selectedCandidates.filter(
    (candidate) => candidate.rowId === rowId,
  );
  const rowSelection = createTrafficDesignSelection(
    [row],
    draft.selection.scope,
    [rowId],
    draft.selection.acceptedModificationIds.filter((id) =>
      rowCandidates.some((candidate) => candidate.id === id),
    ),
  );
  const { title, reason } = submissionMeta(meta);
  const intent = {
    source: row.source,
    destination: row.destination,
    service: trafficServiceInput(row),
    reason: [reason, row.remark?.trim()].filter(Boolean).join('\n'),
  };
  return {
    requestKey: `traffic:${draft.id}:${rowId}`,
    title: title ? `${title} · 第 ${index + 1} 条` : defaultChangeTitle(intent),
    intent,
    instanceId: draft.selection.scope.instanceId ?? 0,
    snapshotId: draft.selection.scope.snapshotId ?? 0,
    ...(draft.sourceOrderId ? { sourceOrderId: draft.sourceOrderId } : {}),
    traffic: { batchId: draft.id, rowId, selection: rowSelection },
  };
}
export async function submitTrafficDesignDraft(
  id: string,
  meta: TrafficSubmissionMeta = {},
  onProgress?: (draft: TrafficDesignDraft) => void,
): Promise<TrafficDesignDraft> {
  const { actor, token } = await principal('network:deploy:create');
  if (!hasPermission(actor.permissions, 'network:firemon:design'))
    throw new Error('当前账号没有策略设计权限。');
  const taskKey = key(actor.id, id);
  const currentGeneration = generation;
  const assertActive = () => {
    if (getAccessToken() !== token || generation !== currentGeneration)
      throw new Error('登录状态已变化，剩余需求未提交，请重新打开草稿。');
  };
  const active = running.get(taskKey);
  if (active) return active;
  const task = (async () => {
    const draft = load(actor.id, id);
    await validateSourceOrder(actor.id, draft.selection, draft.sourceOrderId);
    await reconcileSubmissions(draft);
    assertActive();
    const normalized = submissionMeta(meta);
    if (
      draft.submissionMeta &&
      JSON.stringify(draft.submissionMeta) !== JSON.stringify(normalized)
    )
      throw new Error(
        '批次已开始提交，请保持原申请说明；需要修改时请创建新草稿。',
      );
    for (const rowId of draft.selection.selectedRowIds)
      buildChangePlan(
        trafficDraftInput(draft, rowId, normalized),
        `preflight-${rowId.replace(/[^A-Za-z0-9]/gu, '').slice(-24) || 'row'}`,
      );
    draft.submissionMeta = normalized;
    persist(draft);
    for (const rowId of draft.selection.selectedRowIds) {
      assertActive();
      if (
        draft.submissions.some(
          (item) => item.rowId === rowId && item.status === 'submitted',
        )
      )
        continue;
      let result: TrafficSubmission;
      try {
        const order = await submitChangeOrder(
          actor.id,
          trafficDraftInput(draft, rowId, normalized),
        );
        result = {
          rowId,
          status: 'submitted',
          orderId: order.id,
          orderNumber: order.number,
        };
      } catch (error) {
        assertActive();
        result = {
          rowId,
          status: 'failed',
          error: error instanceof Error ? error.message : '该条申请未能提交。',
        };
      }
      assertActive();
      draft.submissions = [
        ...draft.submissions.filter((item) => item.rowId !== rowId),
        result,
      ];
      persist(draft);
      onProgress?.(clone(draft));
    }
    return clone(draft);
  })();
  running.set(taskKey, task);
  try {
    return await task;
  } finally {
    if (running.get(taskKey) === task) running.delete(taskKey);
  }
}
