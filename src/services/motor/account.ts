import {
  getSessionGeneration,
  getToken,
  MotorApiError,
  request,
  setToken,
} from './http';
import { clearSession } from './session';

export interface AccountProfile {
  id: number;
  username: string;
  name: string;
  email: string;
  phone: string;
  avatar: string;
  departmentName: string;
  postName: string;
  roles: string[];
  createdAt: string;
}

export type ProfileInput = Pick<AccountProfile, 'name' | 'email' | 'phone'> & {
  currentPassword?: string;
};

export function passwordBytes(value: string): number {
  return new TextEncoder().encode(value).length;
}

export function validPassword(value: string): boolean {
  const length = passwordBytes(value);
  return length >= 6 && length <= 72;
}

export function getAccountProfile(): Promise<AccountProfile> {
  return request('/me/profile');
}

export function updateAccountProfile(input: ProfileInput): Promise<void> {
  return request('/me/profile', { method: 'PUT', body: input });
}

export async function changeAccountPassword(input: {
  oldPassword: string;
  newPassword: string;
}) {
  if (!getToken()) throw new MotorApiError(401, 'unauthenticated', '请先登录');
  const generation = getSessionGeneration();
  const result = await request<{ token: string; expiresAt: string }>(
    '/me/password',
    { method: 'PUT', body: input },
  );
  if (generation !== getSessionGeneration())
    throw new MotorApiError(409, 'session_changed', '改密期间登录会话已切换。');
  setToken(result.token);
  return result;
}

export interface MfaStatus {
  enabled: boolean;
  pending: boolean;
  enabledAt: string | null;
  recoveryCodesLeft: number;
}

export function getAccountMfa(): Promise<MfaStatus> {
  return request('/me/mfa');
}

export function setupAccountMfa(password: string) {
  return request<{ secret: string; otpauthUrl: string }>('/me/mfa/setup', {
    method: 'POST',
    body: { password },
  });
}

export function cancelAccountMfa(): Promise<void> {
  return request('/me/mfa/cancel', { method: 'POST' });
}

export async function enableAccountMfa(code: string): Promise<string[]> {
  const result = await request<{ recoveryCodes: string[] }>('/me/mfa/enable', {
    method: 'POST',
    body: { code },
  });
  return result.recoveryCodes;
}

export function disableAccountMfa(input: {
  password: string;
  code: string;
}): Promise<void> {
  return request('/me/mfa/disable', { method: 'POST', body: input });
}

export async function regenerateAccountRecoveryCodes(code: string) {
  const result = await request<{ recoveryCodes: string[] }>(
    '/me/mfa/recovery-codes',
    { method: 'POST', body: { code } },
  );
  return result.recoveryCodes;
}

export const RECOVERY_NEUTRAL_MESSAGE =
  '如果该邮箱关联了可恢复的账号，你将收到密码重置说明。请检查收件箱及垃圾邮件。';

export function getPasswordRecoveryOptions() {
  return request<{ enabled: boolean }>('/password-recovery/options', {
    skipAuth: true,
  });
}

export function requestPasswordRecovery(email: string) {
  return request<{ cooldownSeconds: number }>('/password-recovery/requests', {
    method: 'POST',
    body: { email },
    skipAuth: true,
  });
}

export function validateRecoveryLink(token: string): Promise<void> {
  return request('/password-recovery/validate', {
    method: 'POST',
    body: { token },
    skipAuth: true,
  });
}

export async function resetPassword(input: {
  token: string;
  password: string;
}): Promise<void> {
  await request('/password-recovery/reset', {
    method: 'POST',
    body: input,
    skipAuth: true,
  });
  clearSession();
}
