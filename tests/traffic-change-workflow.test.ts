import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  approveChangeOrder,
  buildChangePlan,
  type ChangePrincipal,
  createChangeOrder,
  startChangeOrder,
} from './fixtures/streamlined/change-workflow';
import {
  clearChangeWorkspace,
  decodeChangeWorkspace,
  getCachedChangeWorkspace,
  sendBackChangeOrder,
} from './fixtures/streamlined/change-workflow-demo';
import {
  analyzeTrafficBatch,
  createTrafficDesignSelection,
  TRAFFIC_FIXTURE_EXAMPLES,
} from './fixtures/streamlined/traffic-batch';
import type { TrafficDesignSelection } from '../src/services/motor/firemon/traffic-batch-types';
import {
  getTrafficDesignDraft,
  saveTrafficDesignDraft,
  submitTrafficDesignDraft,
  type TrafficDesignDraft,
  trafficDraftInput,
} from './fixtures/streamlined/traffic-design-handoff';
import { createDemoSession, signOut } from './fixtures/streamlined/session';

const scope = { instanceId: 101, snapshotId: 7001, context: 'vsys1' };
const at = '2026-12-07T10:30:00.000Z';
const actor: ChangePrincipal = {
  id: 2,
  name: '陈悦',
  username: 'netops',
  permissions: ['network:firemon:design', 'network:deploy:*'],
  changeOrderScope: 'own',
};
function selection(): TrafficDesignSelection {
  const rows = TRAFFIC_FIXTURE_EXAMPLES.map((item) =>
    structuredClone(item.row),
  );
  const result = analyzeTrafficBatch(rows, scope);
  return createTrafficDesignSelection(
    rows,
    scope,
    ['sample-add', 'sample-modify'],
    result.rows.flatMap((row) =>
      row.proposals
        .filter((item) => item.kind === 'modify')
        .map((item) => item.id),
    ),
  );
}
function draft(): TrafficDesignDraft {
  return {
    version: 1,
    id: 'batch-unit-20261207',
    actorId: 2,
    createdAt: at,
    selection: selection(),
    submissions: [],
  };
}
const meta = { title: '支付变更', reason: '支付服务新增健康检查接口' };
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
  vi.unstubAllGlobals();
});

describe('batch design into independent work orders', () => {
  it('submits without batch metadata, preserves only the supplied interface description and remains idempotent', async () => {
    await createDemoSession('operator');
    const rows = TRAFFIC_FIXTURE_EXAMPLES.slice(1, 3).map((item, index) => ({
      ...structuredClone(item.row),
      remark: index === 0 ? '' : '支付平台健康检查接口',
    }));
    const analysis = analyzeTrafficBatch(rows, scope);
    const selected = createTrafficDesignSelection(
      rows,
      scope,
      rows.map((row) => row.id),
      analysis.rows.flatMap((row) =>
        row.proposals
          .filter((proposal) => proposal.requiresAcceptance)
          .map((proposal) => proposal.id),
      ),
    );
    const id = await saveTrafficDesignDraft(selected);
    const result = await submitTrafficDesignDraft(id);
    expect(
      result.submissions.every((item) => item.status === 'submitted'),
    ).toBe(true);
    expect(result.submissionMeta).toEqual({ title: '', reason: '' });
    const orders = getCachedChangeWorkspace(2, 'own').orders.filter(
      (order) => order.traffic?.batchId === id,
    );
    expect(orders).toHaveLength(2);
    expect(
      orders.find((order) => order.traffic?.rowId === 'sample-add')?.intent
        .reason,
    ).toBe('');
    expect(
      orders.find((order) => order.traffic?.rowId === 'sample-modify')?.intent
        .reason,
    ).toBe('支付平台健康检查接口');
    expect(
      orders.every(
        (order) => order.title.includes('→') && order.title.includes('TCP/'),
      ),
    ).toBe(true);
    expect(
      orders.every(
        (order) =>
          order.status === 'pending_approval' && order.tasks.length === 0,
      ),
    ).toBe(true);
    expect(
      (await submitTrafficDesignDraft(id, { title: '', reason: '' }))
        .submissions,
    ).toEqual(result.submissions);
    expect((await getTrafficDesignDraft(id)).submissions).toEqual(
      result.submissions,
    );
  });
  it('keeps one demand per order, freezes complete evidence, creates no deployment before owner confirmation', () => {
    const d = draft();
    const a = createChangeOrder(
      [],
      actor,
      trafficDraftInput(d, 'sample-add', meta),
      'traffic-order-a',
      at,
    );
    const b = createChangeOrder(
      [a],
      actor,
      trafficDraftInput(d, 'sample-modify', meta),
      'traffic-order-b',
      at,
    );
    expect(a.status).toBe('pending_approval');
    expect(a.tasks).toEqual([]);
    expect(b.status).toBe('pending_approval');
    expect(b.tasks).toEqual([]);
    expect(a.plan.traffic?.batchId).toBe(b.plan.traffic?.batchId);
    expect(a.plan.traffic?.rowId).not.toBe(b.plan.traffic?.rowId);
    expect(a.plan.commands.join('\n')).toContain('10.64.20.30/32');
    expect(a.plan.commands.join('\n')).not.toContain('10.64.20.10/32');
    d.selection.sourceDraft[1].source = '10.64.20.99';
    expect(a.traffic?.selection.sourceDraft).toHaveLength(1);
    expect(a.traffic?.selection.sourceDraft[0].source).toBe('10.64.20.30');
  });
  it('modification appends only the accepted missing service and preserves the original rule', () => {
    const plan = buildChangePlan(
      trafficDraftInput(draft(), 'sample-modify', meta),
      'modify-order',
    );
    const text = plan.commands.join('\n');
    expect(text).toContain('protocol tcp port 8443');
    expect(text).not.toContain('port 443');
    expect(text).toContain('rules BATCH-7301-REVIEW service');
    expect(text).not.toMatch(
      /delete|commit| action | source | destination | application /u,
    );
  });
  it('preserves exact uncovered pairs without turning them into an expanded cross-product', () => {
    const row = {
      id: 'pairs',
      source: '10.64.20.30,10.64.20.35',
      destination: '10.64.30.30,10.64.30.37',
      protocol: 'udp' as const,
      ports: '53',
    };
    const d = draft();
    d.selection = createTrafficDesignSelection([row], scope, [row.id], []);
    const plan = buildChangePlan(
      trafficDraftInput(d, row.id, meta),
      'pair-order',
    );
    expect(
      plan.commands.filter((line) => line.endsWith(' action allow')),
    ).toHaveLength(4);
    expect(
      plan.commands.filter((line) => line.includes('ip-netmask')),
    ).toHaveLength(4);
    expect(
      plan.commands.filter((line) => line.includes('protocol udp port 53')),
    ).toHaveLength(1);
    expect(
      plan.commands.filter((line) => line.startsWith('move ')),
    ).toHaveLength(4);
  });
  it('rejects changed candidates, scope, raw intent and missing modification acceptance', () => {
    const input = trafficDraftInput(draft(), 'sample-modify', meta);
    expect(() => buildChangePlan({ ...input, snapshotId: 7002 }, 'x')).toThrow(
      '快照',
    );
    expect(() =>
      buildChangePlan(
        { ...input, intent: { ...input.intent, source: '0.0.0.0/0' } },
        'x',
      ),
    ).toThrow('范围');
    const changed = structuredClone(input);
    if (!changed.traffic) throw new Error('Missing traffic fixture');
    changed.traffic.selection.selectedCandidates[0].services = ['IP'];
    expect(() => buildChangePlan(changed, 'x')).toThrow();
    const unaccepted = structuredClone(input);
    if (!unaccepted.traffic) throw new Error('Missing traffic fixture');
    unaccepted.traffic.selection.acceptedModificationIds = [];
    expect(() => buildChangePlan(unaccepted, 'x')).toThrow('接受');
  });
  it('keeps idempotency bound to the complete selection and rejects new content under the same key', () => {
    const input = trafficDraftInput(draft(), 'sample-add', meta);
    const first = createChangeOrder([], actor, input, 'first', at);
    expect(createChangeOrder([first], actor, input, 'second', at)).toBe(first);
    const changed = structuredClone(input);
    if (!changed.traffic) throw new Error('Missing traffic fixture');
    changed.traffic.batchId = 'different-batch';
    expect(() =>
      createChangeOrder([first], actor, changed, 'second', at),
    ).toThrow('申请标识');
  });
  it('restores canonical batch evidence and rejects storage tampering', () => {
    const order = createChangeOrder(
      [],
      actor,
      trafficDraftInput(draft(), 'sample-add', meta),
      'reload',
      at,
    );
    const raw = { version: 1, actorId: actor.id, orders: [order] };
    expect(decodeChangeWorkspace(raw, actor.id)?.orders[0].plan.digest).toBe(
      order.plan.digest,
    );
    const tampered = structuredClone(raw);
    tampered.orders[0].plan.commands.push('commit');
    expect(decodeChangeWorkspace(tampered, actor.id)).toBeUndefined();
  });
  it('retains one HA task per approved order and applies per-device execution mutual exclusion', () => {
    const d = draft();
    const a = approveChangeOrder(
      createChangeOrder(
        [],
        actor,
        trafficDraftInput(d, 'sample-add', meta),
        'a',
        at,
      ),
      actor,
      '确认精确范围',
      at,
    );
    const b = approveChangeOrder(
      createChangeOrder(
        [],
        actor,
        trafficDraftInput(d, 'sample-modify', meta),
        'b',
        at,
      ),
      actor,
      '确认精确范围',
      at,
    );
    expect(a.tasks).toHaveLength(1);
    expect(b.tasks).toHaveLength(1);
    expect(a.tasks[0].id).not.toBe(b.tasks[0].id);
    const running = startChangeOrder(a, actor, [], at);
    expect(() => startChangeOrder(b, actor, [running], at)).toThrow();
  });
  it('binds saved drafts to the authenticated creator, including administrator reads', async () => {
    await createDemoSession('operator');
    const id = await saveTrafficDesignDraft(selection());
    expect((await getTrafficDesignDraft(id)).actorId).toBe(2);
    await createDemoSession('admin');
    await expect(getTrafficDesignDraft(id)).rejects.toThrow('不属于');
    await signOut();
    await expect(getTrafficDesignDraft(id)).rejects.toThrow();
  });
  it('submits all selected rows independently and retrying the draft creates no duplicate orders', async () => {
    await createDemoSession('operator');
    const id = await saveTrafficDesignDraft(selection());
    const first = await submitTrafficDesignDraft(id, meta);
    expect(first.submissions).toHaveLength(2);
    expect(first.submissions.every((item) => item.status === 'submitted')).toBe(
      true,
    );
    expect(new Set(first.submissions.map((item) => item.orderId)).size).toBe(2);
    const again = await submitTrafficDesignDraft(id, meta);
    expect(again.submissions).toEqual(first.submissions);
    const owned = getCachedChangeWorkspace(2, 'own').orders.filter(
      (item) => item.traffic?.batchId === id,
    );
    expect(owned).toHaveLength(2);
    expect(
      owned.every(
        (item) => item.tasks.length === 0 && item.status === 'pending_approval',
      ),
    ).toBe(true);
    await expect(
      submitTrafficDesignDraft(id, { ...meta, title: '修改批次' }),
    ).rejects.toThrow('已开始提交');
  });

  it('returns only one batch order to fresh review and creates a separately linked replacement after new acceptance', async () => {
    await createDemoSession('operator');
    const originalDraftId = await saveTrafficDesignDraft(selection());
    await submitTrafficDesignDraft(originalDraftId, meta);
    const originalOrders = getCachedChangeWorkspace(2, 'own').orders.filter(
      (order) => order.traffic?.batchId === originalDraftId,
    );
    const source = originalOrders.find(
      (order) => order.traffic?.rowId === 'sample-modify',
    );
    const sibling = originalOrders.find(
      (order) => order.traffic?.rowId === 'sample-add',
    );
    if (!source?.traffic || !sibling)
      throw new Error('Expected both independent orders');
    await sendBackChangeOrder(2, source.id, '请将健康检查端口调整为 8444');
    const restoreId = await saveTrafficDesignDraft(
      source.traffic.selection,
      source.id,
      { restoreOnly: true },
    );
    const restored = await getTrafficDesignDraft(restoreId);
    expect(restored.selection.sourceDraft.map((row) => row.id)).toEqual([
      'sample-modify',
    ]);
    expect(restored.sourceOrderId).toBe(source.id);
    await expect(submitTrafficDesignDraft(restoreId, meta)).rejects.toThrow(
      '重新分析',
    );

    const row = { ...restored.selection.sourceDraft[0], ports: '443,8444' };
    const analysis = analyzeTrafficBatch([row], scope);
    expect(() =>
      createTrafficDesignSelection([row], scope, [row.id], []),
    ).toThrow('接受');
    const accepted = analysis.rows.flatMap((result) =>
      result.proposals
        .filter((proposal) => proposal.requiresAcceptance)
        .map((proposal) => proposal.id),
    );
    const updated = createTrafficDesignSelection(
      [row],
      scope,
      [row.id],
      accepted,
    );
    const revisedId = await saveTrafficDesignDraft(
      updated,
      restored.sourceOrderId,
    );
    const result = await submitTrafficDesignDraft(revisedId, meta);
    expect(result.submissions).toHaveLength(1);
    expect(result.submissions[0].status).toBe('submitted');
    const orders = getCachedChangeWorkspace(2, 'own').orders;
    const replacement = orders.find(
      (order) => order.id === result.submissions[0].orderId,
    );
    expect(replacement?.sourceOrderId).toBe(source.id);
    expect(replacement?.id).not.toBe(source.id);
    expect(replacement?.traffic?.selection.sourceDraft).toEqual([row]);
    expect(replacement?.plan.commands.join('\n')).toContain('port 8444');
    expect(replacement?.status).toBe('pending_approval');
    expect(replacement?.tasks).toEqual([]);
    expect(orders.find((order) => order.id === source.id)?.status).toBe(
      'returned',
    );
    expect(orders.find((order) => order.id === sibling.id)).toEqual(sibling);
  });

  it('rejects reapplication of another owner, an unreturned order, or a second demand hidden in the source draft', async () => {
    await createDemoSession('operator');
    const id = await saveTrafficDesignDraft(selection());
    await submitTrafficDesignDraft(id, meta);
    const source = getCachedChangeWorkspace(2, 'own').orders.find(
      (order) =>
        order.traffic?.batchId === id && order.traffic.rowId === 'sample-add',
    );
    if (!source?.traffic) throw new Error('Expected own batch order');
    await expect(
      saveTrafficDesignDraft(source.traffic.selection, source.id, {
        restoreOnly: true,
      }),
    ).rejects.toThrow('本人的已退回');
    await sendBackChangeOrder(2, source.id, '调整访问范围');
    await expect(
      saveTrafficDesignDraft(selection(), source.id),
    ).rejects.toThrow('一条需求');
    await createDemoSession('admin');
    await expect(
      saveTrafficDesignDraft(source.traffic.selection, source.id, {
        restoreOnly: true,
      }),
    ).rejects.toThrow('本人的已退回');
  });
});
