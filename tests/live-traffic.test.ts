import { beforeEach, expect, it, vi } from 'vitest';
import { api } from '../src/services/motor/firemon/live/api';
import type {
  Analysis,
  Outcome,
} from '../src/services/motor/firemon/live/policy-wire';
import {
  analyzeTrafficBatch,
  createTrafficDraftRow,
} from '../src/services/motor/firemon/live/traffic';

vi.mock('../src/services/motor/firemon/live/api', () => ({ api: vi.fn() }));
vi.mock('../src/services/motor/firemon/live/catalogue', () => ({
  activeScope: {
    snapshotId: 17,
    device: { instance: { id: 9, domainId: 12 } },
  },
  records: new Map(),
  ledgerRules: [],
}));

const row = createTrafficDraftRow({
  id: 'row-1',
  source: '192.0.2.10',
  destination: '198.51.100.2',
  ports: '443',
});
const scope = { instanceId: 9, snapshotId: 17 };
const traffic = '192.0.2.10 -> 198.51.100.2 tcp/443';
function result(verdict: string, path: Partial<Outcome> = {}): Analysis {
  return {
    id: 7,
    requestId: 1,
    requestVersion: 1,
    domainId: 12,
    status: 'succeeded',
    stale: false,
    errorCode: '',
    createdAt: '',
    finishedAt: null,
    basis: { snapshots: { 9: 17 }, versions: { 9: 1 } },
    result: {
      rows: [
        {
          key: row.id,
          source: row.source,
          destination: row.destination,
          service: 'tcp/443',
          notes: '',
          status: 'valid',
          sources: [row.source],
          destinations: [row.destination],
          services: ['tcp/443'],
          verdict,
          issues: [],
          outcomes: [
            {
              instanceId: 9,
              instanceName: 'fw',
              snapshotId: 17,
              fromZone: 'inside',
              toZone: 'outside',
              scope: 'vsys1',
              verdict: 'allowed',
              path: 'inside → outside',
              view: 'original',
              conditional: false,
              inScope: true,
              traffic: [traffic],
              allowed: [traffic],
              denied: [],
              unmatched: [],
              unknown: [],
              rules: [],
              ...path,
            },
          ],
        },
      ],
    },
  };
}
function reply(analysis: Analysis) {
  vi.mocked(api)
    .mockResolvedValueOnce({ id: 1, version: 1 })
    .mockResolvedValueOnce({ id: 7 })
    .mockResolvedValueOnce(analysis);
}
beforeEach(() => vi.resetAllMocks());
it('整个访问需求仍为未知时，单台防火墙的放行证据只能供复核', async () => {
  reply(result('unknown'));
  const batch = await analyzeTrafficBatch([row], scope, true);
  expect(batch.rows[0].status).toBe('review');
  expect(batch.rows[0].combinations[0].covered[0].source).toBe(row.source);
  expect(api).toHaveBeenCalledTimes(3);
});
it('分别展示同一路径的显式拒绝和默认拒绝，不为每个切片分配整条路径的规则', async () => {
  const unmatched = '192.0.2.11 -> 198.51.100.2 tcp/443';
  reply(
    result('denied', {
      verdict: 'denied',
      allowed: [],
      denied: [traffic],
      unmatched: [unmatched],
      rules: [
        {
          id: 'r42',
          name: '拒绝访问',
          action: 'deny',
          disabled: false,
          scheduleState: 'always',
        },
      ],
    }),
  );
  const { rows } = await analyzeTrafficBatch([row], scope, false);
  expect(
    rows[0].combinations[0].uncovered.map((s) => [
      s.source,
      s.reason,
      s.ruleIds,
    ]),
  ).toEqual([
    ['192.0.2.10', '策略拒绝', []],
    ['192.0.2.11', '未匹配显式策略', []],
  ]);
  expect(rows[0].proposals).toEqual([]);
});
it('快照切换后拒绝提交旧作用域，后端分析使用了其他依据时也中止', async () => {
  await expect(
    analyzeTrafficBatch([row], { instanceId: 9, snapshotId: 18 }, true),
  ).rejects.toThrow('快照');
  expect(api).not.toHaveBeenCalled();
  const changed = result('allowed');
  changed.basis = { snapshots: { 9: 18 }, versions: { 9: 2 } };
  reply(changed);
  await expect(analyzeTrafficBatch([row], scope, true)).rejects.toThrow(
    '分析依据',
  );
});
