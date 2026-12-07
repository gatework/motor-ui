import type { NavigationNode } from '@/services/motor/navigation';
import { routeManifest } from '../../config/routeManifest';
import routes from '../../config/routes';

export interface NavigationEntry {
  path: string;
  name: string;
  group: string;
  keywords: string;
}
interface TrustedRoute {
  path: string;
  name?: string;
  component?: string;
  access?: string;
  hideInMenu?: boolean;
  routes?: TrustedRoute[];
}

/** Carry an explicit prototype entrance across a flow; never create one for a normal session. */
export function explicitPreviewParams(search: string): Record<string, string> {
  const params = new URLSearchParams(search);
  if (params.get('preview') !== '1') return {};
  const identity = params.get('previewUser');
  return {
    preview: '1',
    ...(identity && ['admin', 'operator', 'auditor'].includes(identity)
      ? { previewUser: identity }
      : {}),
  };
}
const scopedPages = new Set([
  '/firemon/objects',
  '/firemon/zone-bindings',
  '/firemon/policies',
  '/firemon/policies/design',
  '/firemon/governance',
]);
const aliases: Record<string, string> = {
  '/workbench': '待办 我的工单 设备关注 首页',
  '/firemon/devices': 'HA 设备 清单 成员 快照',
  '/firemon/objects': '地址 服务 端口 对象 NAT 接口 路由 安全区域',
  '/firemon/zone-bindings': '网段 IP CIDR 包含 排除 保护范围',
  '/firemon/policies': '策略 规则 IP 地址 服务端口 查询 台账',
  '/firemon/policies/design': '申请 开通 访问 变更 设计',
  '/firemon/approvals': '审批 确认 工单 待办',
  '/firemon/deployments': '下发 队列 执行 日志 重试',
  '/firemon/governance': '合规 风险 收敛 例外 高危端口',
  '/account/settings': '个人 资料 密码 MFA 安全 设置',
};

/** Reuse trusted route/access declarations; this list cannot create route access. */
export function getAvailableNavigation(
  access: Record<string, boolean>,
  published?: NavigationNode[],
): NavigationEntry[] {
  const output: NavigationEntry[] = [];
  const walk = (items: TrustedRoute[], group: string) => {
    for (const item of items) {
      if (item.access && access[item.access] !== true) continue;
      if (item.routes) walk(item.routes, item.name ?? group);
      if (
        item.component &&
        item.name &&
        (!item.hideInMenu || item.path === '/account/settings')
      ) {
        output.push({
          path: item.path,
          name: item.name,
          group: item.path === '/account/settings' ? '账户' : group,
          keywords: aliases[item.path] ?? '',
        });
      }
    }
  };
  walk(routes, '常用');
  if (!published) return output;
  const managed = new Set<string>(routeManifest.map((route) => route.path));
  const fixed = output.filter((entry) => !managed.has(entry.path));
  const append = (parent: string | null, group: string) => {
    for (const node of published
      .filter((n) => !n.hidden && n.parentKey === parent)
      .sort((a, b) => a.sort - b.sort || a.key.localeCompare(b.key))) {
      if (node.kind === 'group') {
        append(node.key, node.title);
        continue;
      }
      const path = routeManifest.find(
        (route) => route.routeId === node.routeId,
      )?.path;
      const entry = output.find((entry) => entry.path === path);
      if (entry)
        fixed.push({
          ...entry,
          group,
          name: node.title,
          keywords: `${entry.keywords} ${entry.name} ${entry.path}`,
        });
    }
  };
  append(null, '常用');
  return fixed;
}

/** Analysis navigation carries the exact requested scope, including invalid scopes. */
export function workspaceNavigationPath(
  target: string,
  location: { pathname: string; search: string },
): string {
  if (!target.startsWith('/') || target.startsWith('//')) return '/workbench';
  const next = new URL(target, 'https://motor.local');
  if (next.origin !== 'https://motor.local') return '/workbench';
  if (next.pathname === location.pathname && !next.search) {
    return `${next.pathname}${location.search}`;
  }
  if (
    scopedPages.has(next.pathname) &&
    scopedPages.has(location.pathname) &&
    !next.searchParams.has('instanceId') &&
    !next.searchParams.has('snapshotId')
  ) {
    const current = new URLSearchParams(location.search);
    for (const name of ['instanceId', 'snapshotId']) {
      const value = current.get(name);
      if (value !== null) {
        next.searchParams.set(name, value);
      }
    }
  }
  return `${next.pathname}${next.search}${next.hash}`;
}
