import { request } from './http';

export type PermissionDomain = string;
export interface PermissionRecord {
  key: string;
  name: string;
  domain: PermissionDomain;
  domainName: string;
  description: string;
  source: string;
  action: 'read' | 'write';
}

export interface PermissionGroup {
  /** A UI-only grouping key, deliberately different from a backend grant. */
  key: string;
  domain: PermissionDomain;
  name: string;
  description: string;
  source: string;
  permissions: PermissionRecord[];
}

const iamSource = 'internal/iam/permission.go';
const systemSource = 'internal/system/permission.go';

const actionHelp: PermissionRecord[] = [
  {
    key: 'system:user:list',
    name: '查询用户列表',
    domain: 'users',
    domainName: '用户管理',
    description: '查看用户列表及角色选项。',
    source: iamSource,
    action: 'read',
  },
  {
    key: 'system:user:query',
    name: '查询用户详情',
    domain: 'users',
    domainName: '用户管理',
    description: '读取指定用户的完整资料与角色绑定。',
    source: iamSource,
    action: 'read',
  },
  {
    key: 'system:user:create',
    name: '新增用户',
    domain: 'users',
    domainName: '用户管理',
    description: '创建用户并设置初始角色。',
    source: iamSource,
    action: 'write',
  },
  {
    key: 'system:user:edit',
    name: '编辑用户',
    domain: 'users',
    domainName: '用户管理',
    description: '更新用户资料、状态及完整角色绑定。',
    source: iamSource,
    action: 'write',
  },
  {
    key: 'system:user:remove',
    name: '删除用户',
    domain: 'users',
    domainName: '用户管理',
    description: '删除所选用户；当前账号和内置账号受保护。',
    source: iamSource,
    action: 'write',
  },
  {
    key: 'system:user:reset',
    name: '重置密码',
    domain: 'users',
    domainName: '用户管理',
    description: '为指定用户设置新密码。',
    source: iamSource,
    action: 'write',
  },
  {
    key: 'system:department:list',
    name: '查询部门',
    domain: 'departments',
    domainName: '部门管理',
    description: '读取部门树与组织信息。',
    source: iamSource,
    action: 'read',
  },
  {
    key: 'system:department:create',
    name: '新增部门',
    domain: 'departments',
    domainName: '部门管理',
    description: '创建部门并指定上级组织。',
    source: iamSource,
    action: 'write',
  },
  {
    key: 'system:department:edit',
    name: '编辑部门',
    domain: 'departments',
    domainName: '部门管理',
    description: '维护部门资料、排序、状态与层级。',
    source: iamSource,
    action: 'write',
  },
  {
    key: 'system:department:remove',
    name: '删除部门',
    domain: 'departments',
    domainName: '部门管理',
    description: '删除没有下级部门和关联用户的部门。',
    source: iamSource,
    action: 'write',
  },
  {
    key: 'system:role:list',
    name: '查询角色列表',
    domain: 'roles',
    domainName: '角色管理',
    description: '查看角色列表与基本信息。',
    source: iamSource,
    action: 'read',
  },
  {
    key: 'system:role:query',
    name: '查询角色详情',
    domain: 'roles',
    domainName: '角色管理',
    description: '读取指定角色及其完整权限集合。',
    source: iamSource,
    action: 'read',
  },
  {
    key: 'system:role:create',
    name: '新增角色',
    domain: 'roles',
    domainName: '角色管理',
    description: '创建自定义角色。',
    source: iamSource,
    action: 'write',
  },
  {
    key: 'system:role:edit',
    name: '编辑角色',
    domain: 'roles',
    domainName: '角色管理',
    description: '更新角色信息、状态和完整授权集合。',
    source: iamSource,
    action: 'write',
  },
  {
    key: 'system:role:remove',
    name: '删除角色',
    domain: 'roles',
    domainName: '角色管理',
    description: '删除自定义角色并解除相关绑定。',
    source: iamSource,
    action: 'write',
  },
  {
    key: 'system:permission:list',
    name: '查询权限目录',
    domain: 'permissions',
    domainName: '权限目录',
    description: '读取服务端定义的权限树。',
    source: iamSource,
    action: 'read',
  },
  {
    key: 'system:audit:list',
    name: '查询审计日志',
    domain: 'audit',
    domainName: '审计日志',
    description: '查看登录审计与操作审计。',
    source: systemSource,
    action: 'read',
  },
  {
    key: 'system:audit:remove',
    name: '清理审计日志',
    domain: 'audit',
    domainName: '审计日志',
    description: '按截止时间统一清理登录与操作日志。',
    source: systemSource,
    action: 'write',
  },
];

interface PermissionNode {
  key: string;
  name: string;
  children: PermissionNode[];
}
export interface PermissionCatalogue {
  groups: PermissionGroup[];
  directoryKeys: string[];
  permissions: PermissionRecord[];
}
const knownDomains: Record<string, string> = {
  'system:user': 'users',
  'system:department': 'departments',
  'system:role': 'roles',
  'system:permission': 'permissions',
  'system:audit': 'audit',
};
const help = new Map(actionHelp.map((item) => [item.key, item]));
const readActions = new Set([
  'list',
  'query',
  'read',
  'view',
  'get',
  'export',
  'preview',
  'download',
  'search',
  'history',
  'status',
]);
export function permissionCatalogue(
  roots: PermissionNode[],
): PermissionCatalogue {
  const groups = new Map<string, PermissionGroup>();
  const directoryKeys: string[] = [];
  function visit(node: PermissionNode, parent?: PermissionNode) {
    if (node.children.length) {
      directoryKeys.push(node.key);
      for (const child of node.children) visit(child, node);
      return;
    }
    const directory = parent ?? node;
    const domain = knownDomains[directory.key] ?? directory.key;
    const descriptor = help.get(node.key);
    let group = groups.get(domain);
    if (!group) {
      group = {
        key: `domain:${domain}`,
        domain,
        name: descriptor?.domainName ?? directory.name,
        description: directory.name,
        source: '/api/v1/permissions',
        permissions: [],
      };
      groups.set(domain, group);
    }
    group.permissions.push({
      key: node.key,
      name: node.name,
      domain,
      domainName: group.name,
      description: descriptor?.description ?? node.name,
      source: descriptor?.source ?? group.source,
      action:
        descriptor?.action ??
        (readActions.has(node.key.split(':').at(-1) ?? '') ? 'read' : 'write'),
    });
  }
  for (const root of roots) visit(root);
  return {
    groups: [...groups.values()],
    directoryKeys,
    permissions: [...groups.values()].flatMap((group) => group.permissions),
  };
}
export async function getPermissionCatalogue() {
  return permissionCatalogue(await request<PermissionNode[]>('/permissions'));
}
export function permissionLeaves(
  keys: readonly (string | number | bigint)[],
  catalogue: PermissionCatalogue | undefined,
) {
  const leaves = new Set(catalogue?.permissions.map((item) => item.key));
  return [...new Set(keys.map(String).filter((key) => leaves.has(key)))].sort();
}
