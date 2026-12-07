import { listRoles, type RoleRecord } from '@/services/motor/roles';

export interface RoleTableParams {
  current?: number;
  pageSize?: number;
  keyword?: string;
  status?: RoleRecord['status'];
}

/** Page-local ProTable mapping. HTTP/fixture ownership remains in services/motor. */
export async function requestRoleTable(params: RoleTableParams) {
  const result = await listRoles({
    pageIndex: params.current ?? 1,
    pageSize: Math.min(200, Math.max(1, params.pageSize ?? 20)),
    keyword: params.keyword || undefined,
    status: params.status || undefined,
  });
  return { data: result.list, total: result.count, success: true };
}
