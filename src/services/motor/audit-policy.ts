import { hasPermission } from '../../utils/permission';

/** The administrator claim must come from the authenticated service principal. */
export function canRemoveAuditLogs(
  principal: { isAdmin?: boolean; permissions?: string[] } | undefined,
): boolean {
  return (
    principal?.isAdmin === true &&
    hasPermission(principal.permissions, 'system:audit:remove')
  );
}
