import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearChangeWorkspace,
  decodeChangeWorkspace,
  getCachedChangeWorkspace,
  listChangeOrders,
} from './fixtures/streamlined/change-workflow-demo';
import {
  createTrafficDesignSelection,
  TRAFFIC_FIXTURE_EXAMPLES,
} from './fixtures/streamlined/traffic-batch';
import {
  clearTrafficDesignDrafts,
  getTrafficDesignDraft,
  saveTrafficDesignDraft,
  submitTrafficDesignDraft,
} from './fixtures/streamlined/traffic-design-handoff';
import { createDemoSession, signOut } from './fixtures/streamlined/session';

const scope = { instanceId: 101, snapshotId: 7001, context: 'vsys1' };
const meta = { title: '支付服务批量申请', reason: '新增明确的健康检查访问' };
const workspaceKey = 'motor:firemon:change-workspace:v1:user:2';
let values: Map<string, string>;
let quota = Infinity;
let quotaFailures = 0;
let blockWorkspaceWrites = false;
const encodedLength = (value: string) =>
  new TextEncoder().encode(value).byteLength;

function singleSelection() {
  const row = structuredClone(TRAFFIC_FIXTURE_EXAMPLES[1].row);
  return createTrafficDesignSelection([row], scope, [row.id], []);
}
function persistedOrders(batchId: string) {
  const restored = decodeChangeWorkspace(
    JSON.parse(values.get(workspaceKey) ?? 'null'),
    2,
  );
  expect(restored).toBeDefined();
  return (
    restored?.orders.filter((order) => order.traffic?.batchId === batchId) ?? []
  );
}

beforeEach(() => {
  values = new Map();
  quota = Infinity;
  quotaFailures = 0;
  blockWorkspaceWrites = false;
  vi.stubGlobal('sessionStorage', {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      const total = [...values.entries()].reduce(
        (sum, [storedKey, storedValue]) =>
          sum +
          (storedKey === key
            ? 0
            : encodedLength(storedKey) + encodedLength(storedValue)),
        encodedLength(key) + encodedLength(value),
      );
      if (total > quota || (blockWorkspaceWrites && key === workspaceKey)) {
        quotaFailures += 1;
        throw new DOMException('Quota exceeded', 'QuotaExceededError');
      }
      values.set(key, value);
    },
    removeItem: (key: string) => values.delete(key),
    key: (index: number) => [...values.keys()][index] ?? null,
    get length() {
      return values.size;
    },
  });
  clearTrafficDesignDrafts();
  clearChangeWorkspace();
});
afterEach(() => {
  clearTrafficDesignDrafts();
  clearChangeWorkspace();
  vi.unstubAllGlobals();
});

describe('batch design durable storage and recovery', () => {
  it('clears drafts on logout and prevents the remaining in-flight batch from restoring them', async () => {
    await createDemoSession('operator');
    const initialSelection = singleSelection();
    const submittedId = await saveTrafficDesignDraft(initialSelection);
    await submitTrafficDesignDraft(submittedId, meta);
    const initialRow = initialSelection.sourceDraft[0];
    const rows = [
      { ...initialRow, id: 'logout-row-1' },
      {
        ...initialRow,
        id: 'logout-row-2',
        source: '10.64.20.31',
        destination: '10.64.30.31',
      },
    ];
    const inFlightId = await saveTrafficDesignDraft(
      createTrafficDesignSelection(
        rows,
        scope,
        rows.map((row) => row.id),
      ),
    );
    let logoutStarted = false;
    const pending = submitTrafficDesignDraft(inFlightId, meta, () => {
      if (logoutStarted) return;
      logoutStarted = true;
      // The exact AccountMenu cleanup sequence at an asynchronous progress boundary.
      clearTrafficDesignDrafts();
      clearChangeWorkspace();
      void signOut();
    });
    await expect(pending).rejects.toThrow('登录状态已变化');
    expect(logoutStarted).toBe(true);
    expect(
      [...values.keys()].filter((key) =>
        key.startsWith('motor:firemon:traffic-design:v3.2:'),
      ),
    ).toEqual([]);
    await createDemoSession('operator');
    await expect(getTrafficDesignDraft(submittedId)).rejects.toThrow('不存在');
    await expect(getTrafficDesignDraft(inFlightId)).rejects.toThrow('不存在');
    const workspace = await listChangeOrders(2, 'own');
    expect(workspace.orders.some((order) => order.traffic)).toBe(false);
  });

  it('reconciles a saved submitted marker when its order no longer exists, then retries only that demand', async () => {
    await createDemoSession('operator');
    const selection = singleSelection();
    const id = await saveTrafficDesignDraft(selection);
    const first = await submitTrafficDesignDraft(id, meta);
    expect(first.submissions).toHaveLength(1);
    expect(first.submissions[0].status).toBe('submitted');
    const previousOrderId = first.submissions[0].orderId;

    // A missing/invalid workspace must not leave a permanently successful draft marker.
    clearChangeWorkspace(2);
    const restored = await getTrafficDesignDraft(id);
    expect(restored.selection).toEqual(selection);
    expect(restored.submissions[0].status).toBe('failed');
    expect(restored.submissions[0].error).toBeTruthy();

    const retried = await submitTrafficDesignDraft(id, meta);
    expect(retried.submissions).toHaveLength(1);
    expect(retried.submissions[0].status).toBe('submitted');
    expect(retried.submissions[0].orderId).not.toBe(previousOrderId);
    const owned = persistedOrders(id);
    expect(owned).toHaveLength(1);
    expect(owned[0].id).toBe(retried.submissions[0].orderId);
    expect(owned[0].requester.id).toBe(2);
    expect(owned[0].status).toBe('pending_approval');
    expect(owned[0].tasks).toEqual([]);
  });

  it('keeps all 100 independent requests durable within a five MiB session quota', async () => {
    quota = 5 * 1024 * 1024;
    await createDemoSession('operator');
    const rows = Array.from({ length: 100 }, (_, index) => ({
      id: `storage-row-${index + 1}`,
      source: `10.64.20.${index + 30}`,
      destination: `10.64.30.${index + 30}`,
      protocol: 'tcp' as const,
      ports: '8443',
    }));
    const selection = createTrafficDesignSelection(
      rows,
      scope,
      rows.map((row) => row.id),
      [],
    );
    const id = await saveTrafficDesignDraft(selection);
    const result = await submitTrafficDesignDraft(id, meta);
    expect(result.submissions).toHaveLength(100);
    expect(
      result.submissions.every((item) => item.status === 'submitted'),
    ).toBe(true);
    expect(quotaFailures).toBe(0);

    const restoredOrders = persistedOrders(id);
    expect(restoredOrders).toHaveLength(100);
    expect(new Set(restoredOrders.map((order) => order.id)).size).toBe(100);
    expect(new Set(restoredOrders.map((order) => order.requestKey)).size).toBe(
      100,
    );
    for (const order of restoredOrders) {
      expect(order.requester.id).toBe(2);
      expect(order.status).toBe('pending_approval');
      expect(order.tasks).toEqual([]);
      expect(order.traffic?.selection.scope).toEqual(scope);
      expect(order.traffic?.selection.sourceDraft.map((row) => row.id)).toEqual(
        [order.traffic?.rowId],
      );
    }
    const restoredDraft = await getTrafficDesignDraft(id);
    expect(restoredDraft.selection).toEqual(selection);
    expect(restoredDraft.selection.sourceDraft).toHaveLength(100);
    expect(restoredDraft.submissions).toEqual(result.submissions);
  }, 60000);

  it('does not report a durable submission when order storage fails, and retries without duplication', async () => {
    await createDemoSession('operator');
    await listChangeOrders(2, 'own');
    const id = await saveTrafficDesignDraft(singleSelection());
    blockWorkspaceWrites = true;
    const failed = await submitTrafficDesignDraft(id, meta);
    expect(quotaFailures).toBeGreaterThan(0);
    expect(failed.submissions).toHaveLength(1);
    expect(failed.submissions[0].status).toBe('failed');
    expect(failed.submissions[0].error).toBeTruthy();
    expect(persistedOrders(id)).toHaveLength(0);
    expect(
      getCachedChangeWorkspace(2, 'own').orders.filter(
        (order) => order.traffic?.batchId === id,
      ),
    ).toHaveLength(0);

    blockWorkspaceWrites = false;
    const retried = await submitTrafficDesignDraft(id, meta);
    expect(retried.submissions[0].status).toBe('submitted');
    expect(persistedOrders(id)).toHaveLength(1);
    const again = await submitTrafficDesignDraft(id, meta);
    expect(again.submissions).toEqual(retried.submissions);
    expect(persistedOrders(id)).toHaveLength(1);
  });
});
