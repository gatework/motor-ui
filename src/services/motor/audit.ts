import dayjs, { type Dayjs } from 'dayjs';
import timezone from 'dayjs/plugin/timezone';
import utc from 'dayjs/plugin/utc';
import { request } from './http';

dayjs.extend(utc);
dayjs.extend(timezone);

export interface AuditFilter {
  pageIndex?: number;
  pageSize?: number;
  username?: string;
  clientIp?: string;
  from?: string;
  to?: string;
}
export interface AuditPage<T> {
  list: T[];
  count: number;
  pageIndex: number;
  pageSize: number;
}
export interface OperationLog {
  id: number;
  userId: number | null;
  username: string;
  method: string;
  route: string;
  path: string;
  status: number;
  durationMs: number;
  clientIp: string;
  requestId: string;
  createdAt: string;
}
export interface LoginLog {
  id: number;
  userId: number | null;
  username: string;
  success: boolean;
  reason: string;
  clientIp: string;
  userAgent: string;
  createdAt: string;
}

export function listOperations(
  filter: AuditFilter,
): Promise<AuditPage<OperationLog>> {
  return request('/audit/operations', { query: filter });
}

export function listLogins(filter: AuditFilter): Promise<AuditPage<LoginLog>> {
  return request('/audit/logins', { query: filter });
}

export function pruneAudit(before: string): Promise<{ deleted: number }> {
  return request('/audit', { method: 'DELETE', query: { before } });
}

export function formatAuditTime(value: string): string {
  return dayjs(value).tz('Asia/Shanghai').format('YYYY-MM-DD HH:mm:ss');
}
/** Picker wall-clock values are explicitly interpreted in Asia/Shanghai. */
export function auditTimeToRfc3339(
  value: string | Dayjs | undefined,
): string | undefined {
  if (!value) return undefined;
  const wallTime = dayjs.isDayjs(value)
    ? value.format('YYYY-MM-DD HH:mm:ss')
    : value;
  return dayjs.tz(wallTime, 'Asia/Shanghai').format('YYYY-MM-DDTHH:mm:ssZ');
}
/** Derive only the endpoint purpose; ordinary role PUT does not reveal which fields changed. */
export function getOperationName(
  row: Pick<OperationLog, 'route' | 'method'>,
): string {
  const key = `${row.method} ${row.route}`;
  const names: Record<string, string> = {
    'PUT /api/v1/users/:id': '编辑用户信息',
    'PUT /api/v1/roles/:id/permissions': '调整角色授权',
    'POST /api/v1/users': '新增用户',
    'DELETE /api/v1/users': '删除用户',
    'PUT /api/v1/users/:id/status': '变更账号状态',
    'PUT /api/v1/users/:id/password': '重置用户密码',
    'POST /api/v1/roles': '新增角色',
    'PUT /api/v1/roles/:id': '编辑角色信息',
  };
  return names[key] ?? '接口操作';
}
export function getLoginResult(row: Pick<LoginLog, 'success' | 'reason'>): {
  label: string;
  color: string;
} {
  if (row.reason === 'mfa_required')
    return { label: '待二次验证', color: 'processing' };
  return row.success
    ? { label: '登录成功', color: 'success' }
    : { label: '登录失败', color: 'error' };
}
export function getLoginReason(
  row: Pick<LoginLog, 'success' | 'reason'>,
): string {
  const labels: Record<string, string> = {
    mfa_required: '密码验证通过，等待 MFA',
    mfa_verified: '二次验证通过',
    'iam.mfa_code_invalid': '动态验证码或恢复码无效',
    'iam.mfa_challenge_expired': '二次验证已过期',
    'iam.bad_credentials': '用户名或密码不正确',
    'iam.captcha_invalid': '图形验证码无效',
  };
  return labels[row.reason] ?? (row.reason || '认证通过');
}
