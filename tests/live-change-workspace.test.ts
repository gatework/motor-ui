import { expect, it, vi } from 'vitest';
import {
  mapChangeOrder,
  updateOrder,
} from '../src/services/motor/firemon/live/change-workspace';
import * as http from '../src/services/motor/http';

vi.mock('../src/services/motor/firemon/live/traffic', () => ({
  submitLiveRow: vi.fn(),
}));
const issued = '2026-12-08T01:00:00+08:00';
const row = {
  id: 91,
  title: '生产变更',
  status: 'draft',
  version: 2,
  createdAt: issued,
  updatedAt: issued,
  createdBy: 2,
  lastEditorId: 4,
  sourceOrderId: 80,
  approvedBy: 3,
  windowStart: issued,
  windowEnd: '2026-12-08T02:00:00+08:00',
  targets: [
    {
      id: 7,
      deviceName: 'fw',
      deviceIp: '192.0.2.10',
      profile: 'hillstone',
      script: 'command',
      status: 'pending',
      attempted: false,
      completedSteps: 0,
      errorCode: '',
      managed: {
        sourceId: 5,
        sourceVersion: 12,
        commands: ['command'],
        parameters: {
          instanceId: 4,
          instanceName: 'FW-A',
          policyContextId: 12,
          snapshotId: 55,
          context: 'root',
          baseline: 'base',
          expected: 'expected',
          rows: [
            {
              key: 'R1',
              source: '10.0.0.1',
              destination: '10.0.0.2',
              service: 'tcp/443',
              notes: '工单用途',
            },
          ],
          rowKey: 'R1',
          batchId: 'batch',
        },
      },
    },
  ],
  events: [
    {
      id: 2,
      action: 'approve',
      actorId: 3,
      detail: '审批意见',
      createdAt: issued,
    },
  ],
};
it('maps reviewed traffic, approval, version and linked order from Motor records', () => {
  const order = mapChangeOrder(
    row,
    [{ id: 3, name: '审阅人', username: 'reviewer' }],
    false,
  );
  expect(order).toMatchObject({
    id: '91',
    sourceOrderId: '80',
    status: 'queued',
    requester: { id: 2 },
    approval: { actor: { id: 3, name: '审阅人' }, comment: '审批意见' },
    revision: 2,
    lastEditorId: 4,
    rowKey: 'R1',
    batchId: 'batch',
    executionEnabled: false,
    intent: {
      source: '10.0.0.1',
      destination: '10.0.0.2',
      service: 'tcp/443',
      reason: '工单用途',
    },
    plan: {
      instanceId: 4,
      snapshotId: 55,
      commands: ['command'],
      digest: 'expected',
    },
  });
});
it('keeps an uncertain receipt uncertain and prevents retry after any write evidence', () => {
  const t = {
    ...row.targets[0],
    status: 'uncertain',
    attempted: true,
    receipts: [
      {
        id: 9,
        step: 1,
        command: 'command',
        written: 1,
        complete: false,
        writeUnconfirmed: true,
        output: 'unknown',
        createdAt: issued,
      },
    ],
  };
  const out = mapChangeOrder(
    { ...row, status: 'uncertain', targets: [t] },
    [],
    true,
  );
  expect(out.status).toBe('unknown');
  expect(out.canRetry).toBe(false);
  expect(out.tasks[0].logs[0].level).toBe('warning');
  expect(
    mapChangeOrder(
      {
        ...row,
        status: 'failed',
        targets: [{ ...t, status: 'failed', attempted: false }],
      },
      [],
      true,
    ).canRetry,
  ).toBe(false);
});
it('sends independent return reasons and approved windows to scoped Motor actions', async () => {
  const spy = vi.spyOn(http, 'request').mockResolvedValue(undefined);
  try {
    await updateOrder('91', 'return', { version: 1, reason: '调整范围' });
    await updateOrder('91', 'approval', {
      version: 1,
      windowStart: issued,
      windowEnd: row.windowEnd,
    });
    expect(spy.mock.calls[0]).toEqual([
      '/netops/firemon/deployments/91/return',
      { method: 'POST', body: { version: 1, reason: '调整范围' } },
    ]);
    expect(spy.mock.calls[1][1]).toMatchObject({
      method: 'PUT',
      body: { version: 1, windowStart: issued },
    });
  } finally {
    spy.mockRestore();
  }
});
