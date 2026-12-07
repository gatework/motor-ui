import { useQuery } from '@tanstack/react-query';
import { useAccess } from '@umijs/max';
import {
  departmentChoices,
  getDepartmentTree,
} from '@/services/motor/departments';
import { listRoleOptions } from '@/services/motor/roles';
import { listPostOptions } from '@/services/motor/users';

export function useUserOptions(open = true, includePosts = true) {
  const access = useAccess();
  const departments = useQuery({
    queryKey: ['motor', 'departments', 'tree'],
    queryFn: getDepartmentTree,
    enabled: open && access.canDepartmentRead,
  });
  const posts = useQuery({
    queryKey: ['motor', 'post-options'],
    queryFn: listPostOptions,
    enabled: open && includePosts && access.canPostRead,
  });
  const roles = useQuery({
    queryKey: ['roles-options', access.canRoleRead],
    queryFn: () => listRoleOptions(access.canRoleRead),
    enabled: open && (access.canRoleRead || access.canUserRead),
  });
  return {
    departments,
    departmentOptions: departmentChoices(departments.data ?? []),
    posts,
    postOptions: posts.data ?? [],
    roles,
    roleOptions: roles.data ?? [],
  };
}
