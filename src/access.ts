import type { CurrentUser } from '@/services/motor/session';
import { canRemoveAuditLogs } from './services/motor/audit-policy';
import { hasPermission } from './utils/permission';

export default function access(
  initialState: { currentUser?: CurrentUser } | undefined,
) {
  const can = (key: string) =>
    hasPermission(initialState?.currentUser?.permissions, key);
  const abilities = {
    canFiremonList: can('network:firemon:list'),
    canFiremonQuery: can('network:firemon:query'),
    canFiremonEdit: can('network:firemon:edit'),
    canFiremonDesign: can('network:firemon:design'),
    canFiremonCollect: can('network:firemon:collect'),
    canFiremonImport: can('network:firemon:import'),
    canFiremonConfigManage: can('network:firemon:config'),
    canFiremonOnboard: can('network:firemon:onboard'),
    canFiremonChangeRead:
      can('network:deploy:list') && can('network:deploy:query'),
    canFiremonSubmit:
      can('network:firemon:design') && can('network:deploy:create'),
    canFiremonApprove: can('network:deploy:approve'),
    canFiremonExecute: can('network:deploy:execute'),
    canFiremonCancel: can('network:deploy:cancel'),
    canFiremonRetry: can('network:deploy:retry'),
    canUserRead: can('system:user:list'),
    canUserQuery: can('system:user:query'),
    canUserCreate: can('system:user:create'),
    canUserEdit: can('system:user:edit'),
    canUserRemove: can('system:user:remove'),
    canUserReset: can('system:user:reset'),
    canPostRead: can('system:post:list'),
    canDepartmentRead: can('system:department:list'),
    canDepartmentCreate: can('system:department:create'),
    canDepartmentEdit: can('system:department:edit'),
    canDepartmentRemove: can('system:department:remove'),
    canRoleRead: can('system:role:list'),
    canRoleQuery: can('system:role:query'),
    canRoleCreate: can('system:role:create'),
    canRoleEdit: can('system:role:edit'),
    canRoleRemove: can('system:role:remove'),
    canPermissionRead: can('system:permission:list'),
    canAuditRead: can('system:audit:list'),
    canAuditRemove: canRemoveAuditLogs(initialState?.currentUser),
    canNavigationRead: can('system:menu:list'),
    canNavigationEdit: can('system:menu:list') && can('system:menu:edit'),
  };
  return {
    ...abilities,
    // Parent groups only organize reachable pages; they never grant child actions.
    canFiremonGroup:
      abilities.canFiremonList ||
      abilities.canFiremonDesign ||
      abilities.canFiremonChangeRead,
    canSystemGroup:
      abilities.canUserRead ||
      abilities.canDepartmentRead ||
      abilities.canRoleRead ||
      abilities.canPermissionRead ||
      abilities.canNavigationRead,
    canAuditGroup: abilities.canAuditRead,
  };
}
