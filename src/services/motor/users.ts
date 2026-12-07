import { request } from './http';

export type UserStatus = 'active' | 'disabled';
export interface UserInput {
  name: string;
  email: string;
  phone: string;
  departmentId: number | null;
  postId: number | null;
  status: UserStatus;
  remark: string;
  roleIds: number[];
}
export interface UserRecord extends UserInput {
  id: number;
  username: string;
  avatar: string;
  departmentName: string;
  createdAt: string;
  updatedAt: string;
}
export interface NewUser extends UserInput {
  username: string;
  password: string;
}
export interface UserFilter {
  keyword?: string;
  status?: UserStatus;
  departmentId?: number;
  pageIndex?: number;
  pageSize?: number;
}

export interface MotorPage<T> {
  list: T[];
  count: number;
  pageIndex: number;
  pageSize: number;
}

export function listUsers(filter: UserFilter = {}) {
  return request<MotorPage<UserRecord>>('/users', { query: { ...filter } });
}
export function getUser(id: number) {
  return request<UserRecord>(`/users/${id}`);
}
export function validatePassword(password: string) {
  const bytes = new TextEncoder().encode(password).length;
  return bytes >= 6 && bytes <= 72;
}
export function toUserInput(
  detail: UserRecord,
  changed: Partial<UserInput>,
): UserInput {
  return {
    name: changed.name ?? detail.name,
    email: changed.email ?? detail.email,
    phone: changed.phone ?? detail.phone,
    departmentId:
      changed.departmentId === undefined
        ? detail.departmentId
        : changed.departmentId,
    postId: changed.postId === undefined ? detail.postId : changed.postId,
    status: changed.status ?? detail.status,
    remark: changed.remark ?? detail.remark,
    roleIds:
      changed.roleIds === undefined
        ? [...detail.roleIds]
        : [...changed.roleIds],
  };
}
export function updateUser(id: number, input: UserInput) {
  return request<UserRecord>(`/users/${id}`, { method: 'PUT', body: input });
}
export function createUser(input: NewUser) {
  return request<UserRecord>('/users', { method: 'POST', body: input });
}
export function setUserStatus(id: number, status: UserStatus) {
  return request<void>(`/users/${id}/status`, {
    method: 'PUT',
    body: { status },
  });
}
export function deleteUsers(ids: number[]) {
  return request<void>('/users', { method: 'DELETE', body: { ids } });
}
export function resetPassword(id: number, password: string) {
  return request<void>(`/users/${id}/password`, {
    method: 'PUT',
    body: { password },
  });
}

export async function readOptionPages<T>(
  load: (page: number) => Promise<MotorPage<T>>,
) {
  const first = await load(1);
  const records = [...first.list];
  if (first.pageSize < 1) throw new Error('Motor 返回了无效的分页大小');
  for (let page = 2; page <= Math.ceil(first.count / first.pageSize); page++) {
    records.push(...(await load(page)).list);
  }
  return records;
}
export async function listPostOptions() {
  const rows = await readOptionPages((pageIndex) =>
    request<MotorPage<{ id: number; name: string; status: UserStatus }>>(
      '/posts',
      { query: { pageIndex, pageSize: 200 } },
    ),
  );
  return rows.map(({ id, name, status }) => ({
    value: id,
    label: name,
    disabled: status === 'disabled',
  }));
}
