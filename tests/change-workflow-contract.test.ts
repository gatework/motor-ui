import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  approveChangeOrder,
  buildChangePlan,
  type ChangeOrder,
  type ChangePrincipal,
  type ChangeSubmitInput,
  cancelChangeOrder,
  canManageChangeOrder,
  canReadChangeOrder,
  completeTaskStage,
  createChangeOrder,
  getOrderProgress,
  intentPresets,
  interruptRunningOrder,
  type ReadbackEvidence,
  reconcileChangeOrder,
  returnChangeOrder,
  startChangeOrder,
} from './fixtures/streamlined/change-workflow';
import {
  cancelQueuedChangeOrder,
  clearChangeWorkspace,
  confirmChangeOrder,
  decodeChangeWorkspace,
  executeChangeOrder,
  getCachedChangeWorkspace,
  listChangeOrders,
  submitChangeOrder,
} from './fixtures/streamlined/change-workflow-demo';
import { createDemoSession, signOut } from './fixtures/streamlined/session';

const actor: ChangePrincipal = {
  id: 1,
  name: '当前用户',
  username: 'operator',
  permissions: ['network:firemon:design', 'network:deploy:*'],
};
const at = '2026-12-07T06:00:00.000Z';
const input = (key = 'request-a', preset = 0): ChangeSubmitInput => {
  const { title, source, destination, service, reason } = intentPresets[preset];
  return {
    requestKey: key,
    title,
    intent: { source, destination, service, reason },
    instanceId: 101,
    snapshotId: 7001,
  };
};
const submitted = (id = 'order-a', preset = 0) =>
  createChangeOrder([], actor, input(`request-${id}`, preset), id, at);
const approved = (id = 'order-a', preset = 0) =>
  approveChangeOrder(
    submitted(id, preset),
    actor,
    '已核对本工单访问范围与目标。',
    at,
  );
const running = (id = 'order-a') =>
  startChangeOrder(approved(id), actor, [], at);
const complete = (order: ChangeOrder) =>
  completeTaskStage(order, order.tasks[0].id, 'success', at);
const unknown = () => {
  const applying = complete(running());
  return completeTaskStage(applying, applying.tasks[0].id, 'unknown', at);
};
const evidence = (order: ChangeOrder): ReadbackEvidence => ({
  source: 'fixture-readback',
  planDigest: order.plan.digest,
  instanceId: order.plan.instanceId,
  context: order.plan.context,
  matched: true,
  observedAt: at,
});
const encoded = (orders: ChangeOrder[]) => ({
  version: 1,
  actorId: actor.id,
  orders,
});

beforeEach(() => {
  const values = new Map<string, string>();
  vi.stubGlobal('sessionStorage', {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
    key: (index: number) => [...values.keys()][index] ?? null,
    get length() {
      return values.size;
    },
  });
  clearChangeWorkspace();
});
afterEach(() => {
  clearChangeWorkspace();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('work-order creation and confirmation contracts', () => {
  it('submits an immutable intent snapshot without creating deployment tasks', () => {
    const draft = input();
    const order = createChangeOrder([], actor, draft, 'order-a', at);
    draft.intent.reason = 'changed later';
    expect(order.status).toBe('pending_approval');
    expect(order.tasks).toHaveLength(0);
    expect(order.intent.reason).not.toBe(draft.intent.reason);
    expect(order.requester.name).toBe(actor.name);
  });
  it('deduplicates a repeated request key and rejects changed content under the same key', () => {
    const order = submitted();
    expect(
      createChangeOrder([order], actor, input('request-order-a'), 'new-id', at),
    ).toBe(order);
    expect(() =>
      createChangeOrder(
        [order],
        actor,
        { ...input('request-order-a'), title: 'changed' },
        'new-id',
        at,
      ),
    ).toThrow('申请标识已经提交');
  });
  it('creates independent resource names and commands for different work orders', () => {
    const a = submitted('a');
    const b = submitted('b', 1);
    expect(a.plan.ruleName).not.toBe(b.plan.ruleName);
    expect(a.plan.commands.join('\n')).toContain('10.64.20.10/32');
    expect(b.plan.commands.join('\n')).toContain('10.64.20.11/32');
    expect(b.plan.commands.join('\n')).toContain('port 8443');
  });
  it('rejects an unverified range or mismatched snapshot instead of reusing old analysis', () => {
    expect(() =>
      buildChangePlan({ ...input(), snapshotId: 7002 }, 'a'),
    ).toThrow('实例或快照');
    const changed = input();
    changed.intent.source = '0.0.0.0/0';
    expect(() => buildChangePlan(changed, 'a')).toThrow('访问范围已变化');
  });
  it('binds current-user confirmation to the plan revision and creates exactly one HA task', () => {
    const order = approved();
    expect(order.approval?.actor.id).toBe(actor.id);
    expect(order.approval?.revision).toBe(order.revision);
    expect(order.approval?.planDigest).toBe(order.plan.digest);
    expect(order.tasks).toHaveLength(1);
    expect(order.tasks[0].haPeer).toBe('BJ-EDGE-FW02');
    expect(order.tasks[0].stages[2].label).toContain('HA');
    expect(approveChangeOrder(order, actor, '再次点击', at)).toBe(order);
  });
  it('allows an empty confirmation note while still requiring the explicit deployment permission', () => {
    const confirmed = approveChangeOrder(submitted(), actor, '  ', at);
    expect(confirmed.status).toBe('queued');
    expect(confirmed.approval?.comment).toBe('');
    expect(confirmed.tasks).toHaveLength(1);
    expect(
      decodeChangeWorkspace(encoded([confirmed]), actor.id)?.orders[0].approval
        ?.comment,
    ).toBe('');
    expect(() =>
      approveChangeOrder(
        submitted(),
        { ...actor, permissions: ['network:firemon:design'] },
        '同意',
        at,
      ),
    ).toThrow('没有执行此操作的权限');
    expect(() =>
      createChangeOrder(
        [],
        { ...actor, permissions: ['network:deploy:list'] },
        input(),
        'a',
        at,
      ),
    ).toThrow('没有执行此操作的权限');
  });
  it('generates a stable access label without requiring or inventing descriptive text', () => {
    const original = input('without-metadata');
    const request: ChangeSubmitInput = {
      requestKey: original.requestKey,
      instanceId: original.instanceId,
      snapshotId: original.snapshotId,
      intent: {
        source: original.intent.source,
        destination: original.intent.destination,
        service: original.intent.service,
      },
    };
    const order = createChangeOrder([], actor, request, 'optional-meta', at);
    expect(order.title).toBe('10.64.20.10 → 10.64.30.10 · TCP/443');
    expect(order.intent.reason).toBe('');
    expect(order.status).toBe('pending_approval');
    expect(order.tasks).toEqual([]);
    expect(
      createChangeOrder(
        [order],
        actor,
        { ...request, title: '', intent: { ...request.intent, reason: '' } },
        'no-replay',
        at,
      ),
    ).toBe(order);
    expect(() =>
      createChangeOrder(
        [order],
        actor,
        {
          ...request,
          intent: { ...request.intent, reason: '现在补充的接口描述' },
        },
        'changed-description',
        at,
      ),
    ).toThrow('申请标识');
  });
  it('rejects cross-user operations even with the same work-order id', () => {
    expect(() =>
      approveChangeOrder(submitted(), { ...actor, id: 2 }, '同意', at),
    ).toThrow('其他用户');
  });
  it('returns the original order and creates a linked new request without editing approved history', () => {
    const original = returnChangeOrder(submitted(), actor, '请补充说明', at);
    const revised = createChangeOrder(
      [original],
      actor,
      { ...input('new-request'), sourceOrderId: original.id },
      'revision-b',
      at,
    );
    expect(original.status).toBe('returned');
    expect(revised.sourceOrderId).toBe(original.id);
    expect(revised.id).not.toBe(original.id);
    expect(revised.approval).toBeUndefined();
  });
});

describe('deployment isolation and conservative execution', () => {
  it('does not run an unconfirmed order or a plan changed after confirmation', () => {
    expect(() => startChangeOrder(submitted(), actor, [], at)).toThrow(
      '确认记录',
    );
    const changed = structuredClone(approved());
    changed.plan.commands.push('changed');
    expect(() => startChangeOrder(changed, actor, [], at)).toThrow(
      '计划与确认记录不一致',
    );
    const versioned = approved();
    versioned.revision += 1;
    expect(() => startChangeOrder(versioned, actor, [], at)).toThrow(
      '计划与确认记录不一致',
    );
  });
  it('keeps the other order byte-identical when one order runs, fails, retries or cancels', () => {
    const b = approved('b', 1);
    const before = JSON.stringify(b);
    const a = startChangeOrder(approved('a'), actor, [b], at);
    const failed = completeTaskStage(a, a.tasks[0].id, 'failure', at);
    startChangeOrder(failed, actor, [b], at, true);
    cancelChangeOrder(approved('c', 2), actor, at);
    expect(JSON.stringify(b)).toBe(before);
    expect(b.status).toBe('queued');
    expect(b.tasks[0].logs).toHaveLength(0);
  });
  it('serializes the same logical device while preserving separate work-order queues', () => {
    const a = running('a');
    const b = approved('b', 1);
    expect(() => startChangeOrder(b, actor, [a, b], at)).toThrow('已有执行中');
    const done = complete(complete(complete(a)));
    expect(startChangeOrder(b, actor, [done, b], at).status).toBe('running');
  });
  it('rejects another work order task id and does not skip verification', () => {
    const a = running('a');
    const b = approved('b');
    expect(() => completeTaskStage(a, b.tasks[0].id, 'success', at)).toThrow(
      '任务不属于',
    );
    const applied = complete(complete(a));
    expect(applied.status).toBe('running');
    expect(applied.tasks[0].stage).toBe('verify');
    expect(getOrderProgress(applied)).toBe(67);
    const verified = complete(applied);
    expect(verified.status).toBe('succeeded');
    expect(getOrderProgress(verified)).toBe(100);
  });
  it('retries only an explicit precheck failure and records a separate attempt', () => {
    const a = running();
    const failed = completeTaskStage(a, a.tasks[0].id, 'failure', at);
    const retried = startChangeOrder(failed, actor, [], at, true);
    expect(retried.tasks[0].attempt).toBe(2);
    expect(retried.tasks[0].logs.map((log) => log.attempt)).toEqual([1, 1, 2]);
    const done = complete(complete(complete(retried)));
    expect(() => startChangeOrder(done, actor, [], at, true)).toThrow(
      '检查失败',
    );
  });
  it('does not allow cancellation after execution began', () => {
    expect(cancelChangeOrder(approved(), actor, at).status).toBe('cancelled');
    expect(() => cancelChangeOrder(running(), actor, at)).toThrow('仅未执行');
  });
  it('keeps unknown results locked and prohibits blind retry', () => {
    const a = unknown();
    expect(() => startChangeOrder(a, actor, [], at, true)).toThrow('检查失败');
    expect(() => startChangeOrder(approved('b', 1), actor, [a], at)).toThrow(
      '结果待核对',
    );
    expect(() =>
      reconcileChangeOrder(a, actor, at, { ...evidence(a), matched: false }),
    ).toThrow('证据不足');
    expect(a.status).toBe('unknown');
  });
  it('uses matching readback evidence without replaying commands or increasing attempt', () => {
    const a = unknown();
    const attempts = a.tasks[0].attempt;
    expect(() =>
      reconcileChangeOrder(a, actor, at, {
        ...evidence(a),
        planDigest: 'other-order',
      }),
    ).toThrow('证据不足');
    const checked = reconcileChangeOrder(a, actor, at, evidence(a));
    expect(checked.status).toBe('succeeded');
    expect(checked.tasks[0].attempt).toBe(attempts);
    expect(checked.tasks[0].logs.at(-1)?.message).toContain('无重新下发');
  });
  it('restores precheck interruption as safe failure rather than inventing successful writes', () => {
    const interrupted = interruptRunningOrder(running(), at);
    expect(interrupted.status).toBe('failed');
    expect(interrupted.tasks[0].stages[1].status).toBe('pending');
    expect(() =>
      reconcileChangeOrder(interrupted, actor, at, evidence(interrupted)),
    ).toThrow('只有结果待核对');
    expect(
      startChangeOrder(interrupted, actor, [], at, true).tasks[0].attempt,
    ).toBe(2);
  });
  it('restores interruption after write began as unknown, without automatic replay', () => {
    const interrupted = interruptRunningOrder(complete(running()), at);
    expect(interrupted.status).toBe('unknown');
    expect(interrupted.tasks[0].stages[1].status).toBe('unknown');
    expect(
      reconcileChangeOrder(interrupted, actor, at, evidence(interrupted))
        .status,
    ).toBe('succeeded');
  });
});

describe('fixture persistence and session isolation', () => {
  it('defaults to own visibility and gives all-scope administrators read-only access to foreign orders', () => {
    const order = submitted();
    const other = { ...actor, id: 2 };
    expect(canReadChangeOrder(order, other)).toBe(false);
    expect(
      canReadChangeOrder(order, { ...other, changeOrderScope: 'all' }),
    ).toBe(true);
    expect(canManageChangeOrder(order, { ...other })).toBe(false);
    expect(() =>
      approveChangeOrder(
        order,
        { ...other, changeOrderScope: 'all' },
        '尝试代确认',
        at,
      ),
    ).toThrow('其他用户');
  });
  it('shows the operator actual newly created order to an administrator without duplicating its owner partition', async () => {
    await createDemoSession('operator');
    const created = await submitChangeOrder(2, input('operator-real-request'));
    const own = await listChangeOrders(2);
    expect(own.orders).toHaveLength(3);
    expect(own.orders.every((order) => order.requester.id === 2)).toBe(true);
    await createDemoSession('admin');
    const all = await listChangeOrders(1);
    expect(all.orders).toHaveLength(5);
    expect(
      all.orders.find((order) => order.id === created.id)?.requester.username,
    ).toBe('netops');
    const administratorPartition = JSON.parse(
      sessionStorage.getItem('motor:firemon:change-workspace:v1:user:1') ??
        '{}',
    );
    expect(
      administratorPartition.orders.every(
        (order: ChangeOrder) => order.requester.id === 1,
      ),
    ).toBe(true);
    await expect(
      confirmChangeOrder(1, created.id, '尝试代确认'),
    ).rejects.toThrow('其他用户');
    await expect(cancelQueuedChangeOrder(1, created.id)).rejects.toThrow(
      '其他用户',
    );
    expect(
      (await listChangeOrders(1)).orders.find(
        (order) => order.id === created.id,
      )?.status,
    ).toBe('pending_approval');
  });
  it('filters ordinary lists, counts and direct-id lookups even when other owner records exist', async () => {
    await createDemoSession('admin');
    const all = await listChangeOrders(1);
    const foreignId =
      all.orders.find((order) => order.requester.id === 1)?.id ?? '';
    await createDemoSession('operator');
    const own = await listChangeOrders(2, 'all');
    expect(own.orders).toHaveLength(2);
    expect(own.orders.every((order) => order.requester.id === 2)).toBe(true);
    expect(
      getCachedChangeWorkspace(2, 'all').orders.every(
        (order) => order.requester.id === 2,
      ),
    ).toBe(true);
    await expect(
      confirmChangeOrder(2, foreignId, '尝试越权'),
    ).rejects.toMatchObject({ code: 'not_found' });
    await expect(
      confirmChangeOrder(2, 'nonexistent-order', '尝试查询'),
    ).rejects.toMatchObject({ code: 'not_found' });
  });
  it('separates own and all cached views for the same authenticated administrator', async () => {
    await createDemoSession('admin');
    await listChangeOrders(1, 'all');
    expect(getCachedChangeWorkspace(1, 'all').orders).toHaveLength(4);
    expect(getCachedChangeWorkspace(1, 'own').orders).toHaveLength(2);
    expect(
      (await listChangeOrders(1, 'own')).orders.every(
        (order) => order.requester.id === 1,
      ),
    ).toBe(true);
  });
  it('decodes valid persisted work orders and rejects wrong owners, shapes and plan changes', () => {
    const order = approved();
    expect(decodeChangeWorkspace(encoded([order]), 1)?.orders[0].id).toBe(
      order.id,
    );
    expect(decodeChangeWorkspace(encoded([order]), 2)).toBeUndefined();
    const invalid = structuredClone(order);
    invalid.plan.commands[0] = 'unexpected';
    expect(decodeChangeWorkspace(encoded([invalid]), 1)).toBeUndefined();
    expect(
      decodeChangeWorkspace({ version: 99, actorId: 1, orders: [] }, 1),
    ).toBeUndefined();
    expect(
      decodeChangeWorkspace(
        encoded([
          { ...order, tasks: [{ id: 'broken' }] } as unknown as ChangeOrder,
        ]),
        1,
      ),
    ).toBeUndefined();
  });
  it('rejects stored task states that claim success or uncertainty before configuration was sent', () => {
    const queued = approved();
    const falseSuccess = structuredClone(queued);
    falseSuccess.status = 'succeeded';
    falseSuccess.tasks[0].status = 'succeeded';
    expect(decodeChangeWorkspace(encoded([falseSuccess]), 1)).toBeUndefined();
    const falseUnknown = structuredClone(queued);
    falseUnknown.status = 'unknown';
    falseUnknown.tasks[0].status = 'unknown';
    falseUnknown.tasks[0].stages[0].status = 'unknown';
    expect(decodeChangeWorkspace(encoded([falseUnknown]), 1)).toBeUndefined();
    const wrongOrderState = structuredClone(queued);
    wrongOrderState.tasks[0].status = 'running';
    expect(
      decodeChangeWorkspace(encoded([wrongOrderState]), 1),
    ).toBeUndefined();
  });
  it('persists each submitted order under the current user without storing credentials', async () => {
    await createDemoSession();
    const order = await submitChangeOrder(1, input());
    const saved = sessionStorage.getItem(
      'motor:firemon:change-workspace:v1:user:1',
    );
    expect(saved).toContain(order.id);
    expect(saved).not.toContain('local-demo-session');
    expect(
      decodeChangeWorkspace(JSON.parse(saved ?? '{}'), 1)?.orders.some(
        (item) => item.id === order.id,
      ),
    ).toBe(true);
  });
  it('stops an older asynchronous execution after logout and clears its persisted workspace', async () => {
    vi.useFakeTimers();
    await createDemoSession();
    const workspace = await listChangeOrders(1);
    const promise = executeChangeOrder(1, workspace.orders[0].id);
    const rejected = expect(promise).rejects.toThrow('登录状态已变化');
    await vi.advanceTimersByTimeAsync(0);
    clearChangeWorkspace(1);
    await signOut();
    await vi.runAllTimersAsync();
    await rejected;
    expect(getCachedChangeWorkspace(1).orders).toHaveLength(0);
    expect(
      sessionStorage.getItem('motor:firemon:change-workspace:v1:user:1'),
    ).toBeNull();
  });
});
