import { afterEach, expect, it, vi } from 'vitest';
import {
  auditTimeToRfc3339,
  getLoginResult,
  getOperationName,
  listLogins,
  listOperations,
  pruneAudit,
} from '../../../services/motor/audit';
import { canRemoveAuditLogs } from '../../../services/motor/audit-policy';
import * as http from '../../../services/motor/http';

afterEach(() => {
  vi.restoreAllMocks();
});
it('uses the real paginated endpoints and passes the explicit cutoff for both collections', async () => {
  const send = vi
    .spyOn(http, 'request')
    .mockResolvedValue({ list: [], count: 0 });
  const filter = {
    username: 'account',
    from: '2030-01-01T00:00:00+08:00',
    pageIndex: 2,
  };
  await listOperations(filter);
  await listLogins(filter);
  await pruneAudit(filter.from);
  expect(send.mock.calls).toEqual([
    ['/audit/operations', { query: filter }],
    ['/audit/logins', { query: filter }],
    ['/audit', { method: 'DELETE', query: { before: filter.from } }],
  ]);
});
it('requires both the explicit administrator claim and cleanup capability', () => {
  expect(canRemoveAuditLogs({ permissions: ['*'] })).toBe(false);
  expect(
    canRemoveAuditLogs({ isAdmin: true, permissions: ['system:audit:list'] }),
  ).toBe(false);
  expect(
    canRemoveAuditLogs({ isAdmin: true, permissions: ['system:audit:remove'] }),
  ).toBe(true);
});
it('keeps the original time zones and server-derived activity labels', () => {
  expect(auditTimeToRfc3339('2026-12-01 12:00:00')).toBe(
    '2026-12-01T12:00:00+08:00',
  );
  expect(getLoginResult({ success: false, reason: 'mfa_required' }).label).toBe(
    '待二次验证',
  );
  expect(
    getOperationName({ method: 'PUT', route: '/api/v1/roles/:id/permissions' }),
  ).toBe('调整角色授权');
});
