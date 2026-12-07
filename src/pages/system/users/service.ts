import type { UserFilter } from '@/services/motor/users';
import { listUsers } from '@/services/motor/users';

export async function queryUsersForTable(
  params: Omit<UserFilter, 'pageIndex'> & { current?: number },
) {
  const page = await listUsers({
    keyword: params.keyword,
    status: params.status,
    departmentId: params.departmentId,
    pageIndex: params.current || 1,
    pageSize: params.pageSize || 20,
  });
  return { data: page.list, total: page.count, success: true };
}
