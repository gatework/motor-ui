import { describe, expect, it, vi } from 'vitest';
import { request } from '../src/services/motor/http';
import {
  permissionCatalogue,
  permissionLeaves,
} from '../src/services/motor/permissions';
import { setRolePermissions, updateRole } from '../src/services/motor/roles';
import { hasPermission } from '../src/utils/permission';

vi.mock('../src/services/motor/http', () => ({ request: vi.fn() }));
describe('Motor permission catalogue', () => {
  it('discovers registered actions across domains and preserves directory grants separately', () => {
    const catalogue = permissionCatalogue([
      {
        key: 'network',
        name: '网络',
        children: [
          {
            key: 'network:firemon',
            name: '防火墙',
            children: [
              { key: 'network:firemon:collect', name: '采集', children: [] },
            ],
          },
        ],
      },
    ]);
    expect(catalogue.permissions.map((x) => x.key)).toEqual([
      'network:firemon:collect',
    ]);
    expect(catalogue.directoryKeys).toEqual(['network', 'network:firemon']);
    expect(
      permissionLeaves(
        ['network', 'domain:network:firemon', 'network:firemon:collect'],
        catalogue,
      ),
    ).toEqual(['network:firemon:collect']);
    expect(
      hasPermission(catalogue.directoryKeys, 'network:firemon:collect'),
    ).toBe(false);
  });
  it('sends the full stored grants on basic PUT and final keys on dedicated grant assignment', async () => {
    const role = {
      key: 'ops',
      name: '值班',
      status: 'active' as const,
      sort: 10,
      remark: '',
      permissions: ['system:user', 'system:user:list'],
    };
    vi.mocked(request).mockResolvedValueOnce({ ...role, id: 2 });
    await updateRole(2, role);
    expect(request).toHaveBeenLastCalledWith('/roles/2', {
      method: 'PUT',
      body: role,
    });
    await setRolePermissions(2, ['system:user', 'system:user:query']);
    expect(request).toHaveBeenLastCalledWith('/roles/2/permissions', {
      method: 'PUT',
      body: { permissions: ['system:user', 'system:user:query'] },
    });
  });
});
