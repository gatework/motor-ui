import { request } from './http';
import { readOptionPages } from './users';

export interface RoleRecord {
  id: number;
  key: string;
  name: string;
  sort: number;
  status: 'active' | 'disabled';
  remark: string;
  builtin: boolean;
  /** Motor list/options omit permissions; only detail contains the complete set. */
  permissions?: string[];
  createdAt: string;
  updatedAt: string;
}

export type RoleDetail = RoleRecord & { permissions: string[] };

export interface RoleInput {
  key: string;
  name: string;
  sort: number;
  status: RoleRecord['status'];
  remark: string;
  permissions: string[];
}

export interface RoleFilter {
  keyword?: string;
  status?: RoleRecord['status'];
  pageIndex?: number;
  pageSize?: number;
}

export interface RolePage {
  list: RoleRecord[];
  count: number;
  pageIndex: number;
  pageSize: number;
}

export interface RoleOption {
  label: string;
  value: number;
  status: RoleRecord['status'];
}

export async function listRoles(filter: RoleFilter = {}): Promise<RolePage> {
  return request<RolePage>('/roles', { query: { ...filter } });
}
// RoleView omits an empty permissions array on the wire, including detail responses.
async function roleDetail(
  path: string,
  method?: 'POST' | 'PUT',
  body?: RoleInput,
): Promise<RoleDetail> {
  const role = await request<RoleRecord>(path, { method, body });
  return { ...role, permissions: role.permissions ?? [] };
}
export function getRole(id: number) {
  return roleDetail(`/roles/${id}`);
}
export function createRole(input: RoleInput) {
  return roleDetail('/roles', 'POST', input);
}
export function updateRole(id: number, input: RoleInput) {
  return roleDetail(`/roles/${id}`, 'PUT', input);
}
export function setRolePermissions(id: number, permissions: string[]) {
  return request<void>(`/roles/${id}/permissions`, {
    method: 'PUT',
    body: { permissions },
  });
}
export function deleteRoles(input: { ids: number[] }) {
  return request<void>('/roles', { method: 'DELETE', body: input });
}
export async function listRoleOptions(
  includeDisabled = false,
): Promise<RoleOption[]> {
  const records = includeDisabled
    ? await readOptionPages((pageIndex) =>
        listRoles({ pageIndex, pageSize: 200 }),
      )
    : await request<RoleRecord[]>('/roles/options');
  return records.map(({ name, id, status }) => ({
    label: name,
    value: id,
    status,
  }));
}
export function getRoleLabel(id: number, options: RoleOption[]) {
  return options.find((option) => option.value === id)?.label ?? `角色 #${id}`;
}
export function getRoleStatus(id: number, options: RoleOption[]) {
  return options.find((option) => option.value === id)?.status;
}
