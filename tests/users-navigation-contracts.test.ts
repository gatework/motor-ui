import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CLIENT_MANIFEST_VERSION } from '../config/routeManifest';
import { MotorApiError, request } from '../src/services/motor/http';
import {
  descendants,
  getNavigationConfig,
  type NavigationNode,
  replaceNavigation,
  resetNavigation,
  validateNavigation,
} from '../src/services/motor/navigation';
import {
  deleteUsers,
  getUser,
  listUsers,
  resetPassword,
  setUserStatus,
  toUserInput,
  updateUser,
  validatePassword,
} from '../src/services/motor/users';
import { hasPermission } from '../src/utils/permission';

vi.mock('../src/services/motor/http', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/services/motor/http')>()),
  request: vi.fn(),
}));
const send = vi.mocked(request);
beforeEach(() => send.mockReset());
const group = (
  key: string,
  parentKey: string | null = null,
): NavigationNode => ({
  key,
  kind: 'group',
  parentKey,
  title: key,
  icon: 'folder',
  sort: 10,
  hidden: false,
});
const page = (
  key: string,
  parentKey: string | null,
  routeId = 'iam.users',
): NavigationNode => ({
  key,
  kind: 'page',
  parentKey,
  routeId,
  title: key,
  icon: 'user',
  sort: 10,
  hidden: false,
});

describe('Motor HTTP user commands', () => {
  it('round-trips full editable input including disabled role IDs and accepts explicit clears', async () => {
    const detail = {
      id: 47,
      username: 'user',
      name: 'U',
      email: '',
      phone: '',
      avatar: '',
      roleIds: [2, 5],
      departmentId: 6,
      postId: null,
      status: 'active' as const,
      remark: 'old',
      departmentName: 'Ops',
      createdAt: '',
      updatedAt: '',
    };
    send.mockResolvedValueOnce(detail);
    const input = toUserInput(await getUser(47), {
      name: 'new',
      departmentId: null,
      remark: '',
    });
    await updateUser(47, input);
    expect(input).toEqual({
      name: 'new',
      email: '',
      phone: '',
      roleIds: [2, 5],
      departmentId: null,
      postId: null,
      status: 'active',
      remark: '',
    });
    expect(send).toHaveBeenLastCalledWith('/users/47', {
      method: 'PUT',
      body: input,
    });
    expect(input.roleIds).not.toBe(detail.roleIds);
  });
  it('sends subtree and status filters and uses the dedicated commands', async () => {
    const filters = {
      pageIndex: 2,
      pageSize: 20,
      departmentId: 11,
      status: 'disabled' as const,
    };
    await listUsers(filters);
    expect(send).toHaveBeenLastCalledWith('/users', { query: filters });
    await deleteUsers([3, 4]);
    expect(send).toHaveBeenLastCalledWith('/users', {
      method: 'DELETE',
      body: { ids: [3, 4] },
    });
    await setUserStatus(4, 'active');
    expect(send).toHaveBeenLastCalledWith('/users/4/status', {
      method: 'PUT',
      body: { status: 'active' },
    });
    await resetPassword(4, ' example ');
    expect(send).toHaveBeenLastCalledWith('/users/4/password', {
      method: 'PUT',
      body: { password: ' example ' },
    });
  });
  it.each([
    ['12345', false],
    ['123456', true],
    ['中'.repeat(24), true],
    ['中'.repeat(25), false],
    [' abcd ', true],
  ])('uses UTF-8 password bytes', (value, ok) =>
    expect(validatePassword(value as string)).toBe(ok),
  );
});
describe('Motor navigation revision contract', () => {
  it('sends the reviewed revision once and preserves stale drafts', async () => {
    const input = {
      version: 7,
      clientManifestVersion: CLIENT_MANIFEST_VERSION,
      items: [group('ops')],
    };
    send.mockRejectedValueOnce(
      new MotorApiError(409, 'system.navigation_conflict', 'conflict'),
    );
    await expect(replaceNavigation(input)).rejects.toMatchObject({
      reason: 'conflict',
    });
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith('/navigation/config', {
      method: 'PUT',
      body: input,
    });
    expect(input.items[0].key).toBe('ops');
  });
  it('loads the editor snapshot and sends default resets as conditional writes', async () => {
    await getNavigationConfig();
    expect(send).toHaveBeenLastCalledWith('/navigation/config');
    await resetNavigation(8);
    expect(send).toHaveBeenLastCalledWith('/navigation/reset', {
      method: 'POST',
      body: { version: 8, clientManifestVersion: CLIENT_MANIFEST_VERSION },
    });
  });
});
describe('Navigation tree structural validation', () => {
  it('accepts the known default tree', () =>
    expect(() =>
      validateNavigation([group('system'), page('users', 'system')]),
    ).not.toThrow());
  it('rejects cycles', () =>
    expect(() =>
      validateNavigation([group('a', 'b'), group('b', 'a')]),
    ).toThrow('循环'));
  it('rejects a route not present in the trusted manifest', () =>
    expect(() =>
      validateNavigation([page('unknown', null, 'unregistered.page')]),
    ).toThrow('页面未注册'));
  it('rejects duplicated node identifiers', () =>
    expect(() => validateNavigation([group('same'), group('same')])).toThrow(
      '标识重复',
    ));
  it('rejects duplicated use of the same registered route', () =>
    expect(() =>
      validateNavigation([page('one', null), page('two', null)]),
    ).toThrow('已存在于导航'));
  it('rejects missing parent nodes', () =>
    expect(() => validateNavigation([page('one', 'missing')])).toThrow(
      '父节点',
    ));
  it('rejects using a page as another page’s parent', () =>
    expect(() =>
      validateNavigation([page('one', null), page('two', 'one', 'iam.roles')]),
    ).toThrow('父节点'));
  it('allows exactly three levels', () =>
    expect(() =>
      validateNavigation([group('a'), group('b', 'a'), page('leaf', 'b')]),
    ).not.toThrow());
  it('rejects a fourth level', () =>
    expect(() =>
      validateNavigation([
        group('a'),
        group('b', 'a'),
        group('c', 'b'),
        page('leaf', 'c'),
      ]),
    ).toThrow('三级'));
  it('reports nested descendants for parent-picker exclusions', () =>
    expect(
      descendants([group('a'), group('b', 'a'), page('leaf', 'b')], 'a'),
    ).toEqual(['b', 'leaf']));
});

describe('Casbin keyMatch-compatible permission checks', () => {
  it('does not treat a structural parent as a child permission grant', () => {
    expect(hasPermission(['system:user'], 'system:user:edit')).toBe(false);
    expect(hasPermission(['system:user:list'], 'system:user:edit')).toBe(false);
    expect(hasPermission(['system:user:edit'], 'system:user:edit')).toBe(true);
  });
  it('follows wildcard prefix matching, including the first wildcard position', () => {
    expect(hasPermission(['*'], 'system:user:edit')).toBe(true);
    expect(hasPermission(['system:user:*'], 'system:user:edit')).toBe(true);
    expect(hasPermission(['system:user:*'], 'system:role:edit')).toBe(false);
    expect(hasPermission(['system:*:ignoredSuffix'], 'system:user:edit')).toBe(
      true,
    );
  });
  it('never infers permissions from a role label or missing snapshot', () => {
    expect(hasPermission(['admin'], 'system:user:edit')).toBe(false);
    expect(hasPermission(undefined, 'system:user:list')).toBe(false);
    expect(hasPermission([], 'system:user:list')).toBe(false);
  });
});
