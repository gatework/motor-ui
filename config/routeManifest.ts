/** Trusted code manifest; never loaded from editable server fields. */
export const CLIENT_MANIFEST_VERSION = 'motor-ui.phase1.2026-12';
export const routeManifest = [
  {
    routeId: 'iam.users',
    path: '/system/users',
    title: '用户管理',
    requiredPermissions: ['system:user:list'],
  },
  {
    routeId: 'iam.departments',
    path: '/system/departments',
    title: '部门管理',
    requiredPermissions: ['system:department:list'],
  },
  {
    routeId: 'iam.roles',
    path: '/system/roles',
    title: '角色管理',
    requiredPermissions: ['system:role:list'],
  },
  {
    routeId: 'iam.permissions',
    path: '/system/permissions',
    title: '权限目录',
    requiredPermissions: ['system:permission:list'],
  },
  {
    routeId: 'system.menus',
    path: '/system/menus',
    title: '菜单管理',
    requiredPermissions: ['system:menu:list'],
  },
  {
    routeId: 'audit.operations',
    path: '/audit/operations',
    title: '操作日志',
    requiredPermissions: ['system:audit:list'],
  },
  {
    routeId: 'audit.logins',
    path: '/audit/logins',
    title: '登录日志',
    requiredPermissions: ['system:audit:list'],
  },
] as const;
