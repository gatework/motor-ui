import {
  CLIENT_MANIFEST_VERSION,
  routeManifest,
} from '../../../config/routeManifest';
import { MotorApiError, type RequestOptions, request } from './http';

interface Presentation {
  key: string;
  parentKey: string | null;
  title: string;
  icon: string | null;
  sort: number;
  hidden: boolean;
}
export type NavigationNode = Presentation &
  ({ kind: 'group' } | { kind: 'page'; routeId: string });
export interface NavigationConfig {
  version: number;
  savedManifestVersion: string;
  items: NavigationNode[];
  updatedAt: string;
  updatedBy: number | null;
}
export interface NavigationEditorResponse {
  config: NavigationConfig;
  activeManifestVersion: string;
}
export interface ReplaceNavigation {
  version: number;
  clientManifestVersion: string;
  items: NavigationNode[];
}
export const iconOptions = [
  'setting',
  'user',
  'team',
  'apartment',
  'safety',
  'appstore',
  'audit',
  'file',
  'login',
  'folder',
] as const;
export class NavigationError extends Error {
  constructor(
    public reason: 'invalid' | 'conflict' | 'manifest',
    message: string,
  ) {
    super(message);
    this.name = 'NavigationError';
  }
}
export function descendants(items: NavigationNode[], key: string): string[] {
  const found = new Set<string>();
  const visit = (parent: string) => {
    for (const n of items.filter((n) => n.parentKey === parent))
      if (!found.has(n.key)) {
        found.add(n.key);
        visit(n.key);
      }
  };
  visit(key);
  return [...found];
}
export function validateNavigation(items: NavigationNode[]): void {
  if (items.length > 200)
    throw new NavigationError('invalid', '最多支持 200 个导航节点');
  const keys = new Set<string>();
  const routeIds = new Set<string>();
  for (const node of items) {
    if (keys.has(node.key))
      throw new NavigationError('invalid', '导航节点标识重复');
    keys.add(node.key);
    if (!node.title.trim() || [...node.title.trim()].length > 40)
      throw new NavigationError('invalid', '显示名称需为 1–40 个字符');
    if (!Number.isInteger(node.sort) || node.sort < 0 || node.sort > 9999)
      throw new NavigationError('invalid', '排序需为 0–9999 的整数');
    if (node.icon && !iconOptions.some((icon) => icon === node.icon))
      throw new NavigationError('invalid', '请从图标白名单中选择');
    if (node.kind === 'page') {
      if (
        !routeManifest.some((r) => r.routeId === node.routeId) ||
        routeIds.has(node.routeId)
      )
        throw new NavigationError('invalid', '页面未注册或已存在于导航');
      routeIds.add(node.routeId);
    }
    let parent = node.parentKey;
    let depth = 1;
    const visited = new Set([node.key]);
    while (parent) {
      if (visited.has(parent))
        throw new NavigationError('invalid', '导航不能形成循环');
      visited.add(parent);
      const p = items.find((n) => n.key === parent);
      if (p?.kind !== 'group')
        throw new NavigationError('invalid', '父节点必须是已有分组');
      parent = p.parentKey;
      depth += 1;
      if (depth > 3) throw new NavigationError('invalid', '最多支持三级导航');
    }
  }
}
export interface PublishedNavigation {
  version: number;
  activeManifestVersion: string;
  items: NavigationNode[];
}
export function getPublishedNavigation(signal?: AbortSignal) {
  return request<PublishedNavigation>('/navigation', { signal });
}
export function getNavigationConfig() {
  return request<NavigationEditorResponse>('/navigation/config');
}
async function writeNavigation(path: string, options: RequestOptions) {
  try {
    return await request<NavigationEditorResponse>(path, options);
  } catch (e) {
    if (e instanceof MotorApiError) {
      if (e.reason === 'system.navigation_conflict')
        throw new NavigationError(
          'conflict',
          '配置已被其他管理员更新。你的草稿已保留，请查看最新版本后重新编辑。',
        );
      if (e.reason === 'system.navigation_manifest_changed')
        throw new NavigationError(
          'manifest',
          '前端版本与服务器发布版本不一致，请更新页面后再编辑。',
        );
      if (e.reason === 'system.navigation_invalid')
        throw new NavigationError('invalid', e.message);
    }
    throw e;
  }
}
export function replaceNavigation(input: ReplaceNavigation) {
  validateNavigation(input.items);
  return writeNavigation('/navigation/config', { method: 'PUT', body: input });
}
export function resetNavigation(version: number) {
  return writeNavigation('/navigation/reset', {
    method: 'POST',
    body: { version, clientManifestVersion: CLIENT_MANIFEST_VERSION },
  });
}
