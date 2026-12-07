import { describe, expect, it } from 'vitest';
import getAccess from '../src/access';
import {
  changeOrderPath,
  personalWorkSummary,
} from '../src/pages/workbench/model';
import type { ChangeOrder } from '../src/services/motor/firemon/change-workflow';
import {
  getAvailableNavigation,
  workspaceNavigationPath,
} from '../src/utils/navigation';

function accessFor(permissions: string[], roles: string[] = ['operator']) {
  return getAccess({
    currentUser: {
      id: 2,
      username: 'test',
      name: '测试用户',
      permissions,
      roles,
    },
  });
}

function order(
  id: string,
  owner: number,
  status: ChangeOrder['status'],
): ChangeOrder {
  return {
    id,
    number: id,
    title: '测试工单',
    status,
    requester: { id: owner, username: `user${owner}`, name: `用户${owner}` },
    submittedAt: '2026-12-07T09:00:00+08:00',
    updatedAt: '2026-12-07T09:00:00+08:00',
    revision: 1,
    requestKey: id,
    intent: {
      source: '10.0.0.1',
      destination: '10.0.1.1',
      service: 'TCP/443',
      reason: '业务访问',
    },
    plan: {
      instanceId: 101,
      snapshotId: 7001,
      deviceName: 'FW',
      context: 'vsys1',
      member: 'FW01',
      haPeer: 'FW02',
      sourceZone: 'A',
      destinationZone: 'B',
      ruleName: 'rule',
      commands: [],
      summary: '',
      digest: id,
    },
    tasks: [],
    events: [],
  };
}

describe('workbench privacy and task routing', () => {
  const mixed = [
    order('mine-pending', 1, 'pending_approval'),
    order('other-queued', 2, 'queued'),
    order('mine-returned', 1, 'returned'),
    order('mine-unknown', 1, 'unknown'),
    order('mine-done', 1, 'succeeded'),
  ];
  it('counts personal work even when admin data includes foreign orders', () => {
    const summary = personalWorkSummary(mixed, 1);
    expect(summary.pending).toBe(1);
    expect(summary.queued).toBe(0);
    expect(summary.attention).toBe(2);
    expect(summary.todo.map((item) => item.id)).toEqual([
      'mine-pending',
      'mine-returned',
      'mine-unknown',
    ]);
  });
  it('has no personal task scope without an authenticated actor', () => {
    expect(personalWorkSummary(mixed, 0).todo).toEqual([]);
  });
  it('returns revision work to approval, and unknown execution to its queue detail', () => {
    expect(changeOrderPath(mixed[2])).toBe(
      '/firemon/approvals?orderId=mine-returned',
    );
    expect(changeOrderPath(mixed[3])).toBe(
      '/firemon/deployments?orderId=mine-unknown',
    );
  });
});

describe('trusted navigation and exact analysis scope', () => {
  it('hides empty groups even if a display role happens to be named admin', () => {
    const access = accessFor([], ['admin']);
    expect(access.canSystemGroup).toBe(false);
    expect(access.canAuditGroup).toBe(false);
    expect(access.canFiremonGroup).toBe(false);
    expect(
      getAvailableNavigation(access)
        .map((entry) => entry.path)
        .sort(),
    ).toEqual(['/account/settings', '/workbench']);
  });

  it('keeps a partly authorized system group without exposing sibling pages', () => {
    const access = accessFor(['system:department:list']);
    expect(access.canSystemGroup).toBe(true);
    expect(
      getAvailableNavigation(access)
        .map((entry) => entry.path)
        .sort(),
    ).toEqual(['/account/settings', '/system/departments', '/workbench']);
  });

  it('keeps the FireMon group for order readers only after both read permissions exist', () => {
    expect(accessFor(['network:deploy:list']).canFiremonGroup).toBe(false);
    const access = accessFor(['network:deploy:list', 'network:deploy:query']);
    expect(access.canFiremonGroup).toBe(true);
    expect(
      getAvailableNavigation(access)
        .map((entry) => entry.path)
        .sort(),
    ).toEqual([
      '/account/settings',
      '/firemon/approvals',
      '/firemon/deployments',
      '/workbench',
    ]);
  });

  it('shows audit pages only from their existing read permission', () => {
    expect(accessFor(['system:audit:remove']).canAuditGroup).toBe(false);
    const access = accessFor(['system:audit:list']);
    expect(access.canAuditGroup).toBe(true);
    expect(
      getAvailableNavigation(access)
        .map((entry) => entry.path)
        .sort(),
    ).toEqual([
      '/account/settings',
      '/audit/logins',
      '/audit/operations',
      '/workbench',
    ]);
  });

  it('does not list unauthorized management pages', () => {
    const pages = getAvailableNavigation(accessFor(['network:firemon:list']));
    expect(pages.some((page) => page.path === '/workbench')).toBe(true);
    expect(pages.some((page) => page.path === '/firemon/objects')).toBe(true);
    expect(pages.some((page) => page.path === '/system/users')).toBe(false);
    expect(pages.some((page) => page.path === '/firemon/approvals')).toBe(
      false,
    );
    expect(pages.some((page) => page.path === '/account/settings')).toBe(true);
  });
  it('carries instance and snapshot while clearing page-specific selection', () => {
    expect(
      workspaceNavigationPath('/firemon/policies', {
        pathname: '/firemon/objects',
        search: '?instanceId=102&snapshotId=7002&kind=address&objectId=2001',
      }),
    ).toBe('/firemon/policies?instanceId=102&snapshotId=7002');
  });
  it('preserves invalid requested scope rather than falling back to fixture 101', () => {
    expect(
      workspaceNavigationPath('/firemon/governance', {
        pathname: '/firemon/objects',
        search: '?instanceId=102&snapshotId=invalid',
      }),
    ).toBe('/firemon/governance?instanceId=102&snapshotId=invalid');
  });
  it('keeps current page filters and explicit target scope', () => {
    const location = {
      pathname: '/firemon/policies',
      search: '?instanceId=102&snapshotId=7002&tab=services',
    };
    expect(workspaceNavigationPath('/firemon/policies', location)).toBe(
      `/firemon/policies${location.search}`,
    );
    expect(
      workspaceNavigationPath(
        '/firemon/objects?instanceId=101&snapshotId=7001',
        location,
      ),
    ).toBe('/firemon/objects?instanceId=101&snapshotId=7001');
  });
  it('does not mix work-order selection or account routes with an analysis scope', () => {
    expect(
      workspaceNavigationPath('/firemon/deployments', {
        pathname: '/firemon/objects',
        search: '?instanceId=102&snapshotId=7002',
      }),
    ).toBe('/firemon/deployments');
    expect(
      workspaceNavigationPath('/system/users', {
        pathname: '/firemon/objects',
        search: '?instanceId=102&snapshotId=7002',
      }),
    ).toBe('/system/users');
  });
  it('does not pair an explicit target instance with the previous snapshot', () => {
    const location = {
      pathname: '/firemon/policies',
      search: '?instanceId=102&snapshotId=7002',
    };
    expect(
      workspaceNavigationPath('/firemon/objects?instanceId=101', location),
    ).toBe('/firemon/objects?instanceId=101');
    expect(
      workspaceNavigationPath('/firemon/objects?snapshotId=7001', location),
    ).toBe('/firemon/objects?snapshotId=7001');
  });
  it('rejects offsite targets', () => {
    expect(
      workspaceNavigationPath('//example.com', {
        pathname: '/workbench',
        search: '',
      }),
    ).toBe('/workbench');
    expect(
      workspaceNavigationPath('https://example.com', {
        pathname: '/workbench',
        search: '',
      }),
    ).toBe('/workbench');
  });
});
