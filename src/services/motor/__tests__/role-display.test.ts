import { expect, it, vi } from 'vitest';
import { request } from '../http';
import {
  getRole,
  getRoleLabel,
  getRoleStatus,
  listRoleOptions,
} from '../roles';

vi.mock('../http', () => ({ request: vi.fn() }));
it('uses actual display rows and retains unknown IDs', async () => {
  vi.mocked(request).mockResolvedValueOnce([
    { id: 72, name: '值班员', status: 'active' },
  ]);
  const options = await listRoleOptions();
  expect(request).toHaveBeenCalledWith('/roles/options');
  expect(getRoleLabel(72, options)).toBe('值班员');
  expect(getRoleStatus(72, options)).toBe('active');
  expect(getRoleLabel(5, options)).toBe('角色 #5');
  expect(getRoleStatus(5, options)).toBeUndefined();
  vi.mocked(request).mockResolvedValueOnce({ id: 72, name: '值班员' });
  expect((await getRole(72)).permissions).toEqual([]);
});
