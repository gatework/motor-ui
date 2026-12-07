import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  changeAccountPassword,
  requestPasswordRecovery,
  resetPassword,
  updateAccountProfile,
  validateRecoveryLink,
  validPassword,
} from '../../../services/motor/account';
import { getToken, setToken } from '../../../services/motor/http';
import {
  getCaptcha,
  getCurrentUser,
  getSessionState,
  login,
  signOut,
  verifyMfa,
} from '../../../services/motor/session';
import { currentRedirect, loginPath, safeRedirect } from '../shared/redirect';

const fetcher = vi.fn<typeof fetch>();
function respond(data: unknown, status = 200, reason?: string) {
  fetcher.mockResolvedValueOnce(
    Response.json({ code: status, msg: '测试响应', data, reason }, { status }),
  );
}
beforeEach(() => {
  const values = new Map<string, string>();
  vi.stubGlobal('sessionStorage', {
    getItem: (k: string) => values.get(k),
    setItem: (k: string, v: string) => values.set(k, v),
    removeItem: (k: string) => values.delete(k),
  });
  vi.stubGlobal('fetch', fetcher);
});
afterEach(() => {
  fetcher.mockReset();
  vi.unstubAllGlobals();
});

it('uses a server captcha and exchanges a separate MFA challenge for a token', async () => {
  respond({ id: 'captcha', image: 'data:image/png;base64,cA==' });
  expect((await getCaptcha()).id).toBe('captcha');
  respond({ mfaRequired: true, challengeToken: 'challenge', expiresIn: 300 });
  const input = {
    username: 'case',
    password: ' untrimmed ',
    captchaId: 'captcha',
    captcha: '0123',
  };
  await login(input);
  expect(fetcher.mock.calls[1][0]).toBe('/api/v1/session');
  expect(JSON.parse(String(fetcher.mock.calls[1][1]?.body))).toEqual(input);
  expect(getSessionState().status).toBe('mfa_required');
  expect(getToken()).toBeUndefined();
  respond(null, 400, 'iam.mfa_code_invalid');
  await expect(
    verifyMfa({ challengeId: 'challenge', method: 'totp', code: '123456' }),
  ).rejects.toMatchObject({ reason: 'iam.mfa_code_invalid' });
  respond({ token: 'signed-in' });
  await verifyMfa({
    challengeId: 'challenge',
    method: 'recovery',
    code: 'single-use',
  });
  expect(JSON.parse(String(fetcher.mock.calls[3][1]?.body))).toEqual({
    challengeToken: 'challenge',
    recoveryCode: 'single-use',
  });
  expect(getSessionState()).toEqual({
    status: 'authenticated',
    token: 'signed-in',
  });
});

it('maps the server administrator claim independently and rotates the token after changing password', async () => {
  setToken('old');
  respond({
    userId: 7,
    username: 'admin',
    roles: ['admin'],
    name: '管理员',
    permissions: ['*'],
    isAdministrator: false,
  });
  expect(await getCurrentUser()).toMatchObject({ id: 7, isAdmin: false });
  expect(
    new Headers(fetcher.mock.calls[0][1]?.headers).get('Authorization'),
  ).toBe('Bearer old');
  expect(validPassword('界'.repeat(24))).toBe(true);
  expect(validPassword('界'.repeat(25))).toBe(false);
  respond({ token: 'new', expiresAt: '2030-01-01T00:00:00Z' });
  await changeAccountPassword({
    oldPassword: 'oldPassword',
    newPassword: 'replacement',
  });
  expect(getToken()).toBe('new');
  respond(null);
  await updateAccountProfile({
    name: 'A',
    email: 'a@example.org',
    phone: '',
    currentPassword: 'replacement',
  });
  expect(JSON.parse(String(fetcher.mock.calls[2][1]?.body))).toMatchObject({
    currentPassword: 'replacement',
  });
  respond(null);
  await signOut();
  expect(getToken()).toBeUndefined();
});

it('discards a password response after signing out', async () => {
  setToken('original');
  const response = Promise.withResolvers<Response>();
  fetcher.mockReturnValueOnce(response.promise);
  const change = changeAccountPassword({
    oldPassword: 'previous',
    newPassword: 'replacement',
  });
  respond(null);
  await signOut();
  response.resolve(Response.json({ code: 200, data: { token: 'rotated' } }));
  await expect(change).rejects.toMatchObject({ reason: 'session_changed' });
  expect(getToken()).toBeUndefined();
});

it('keeps a new session when older password and logout responses arrive', async () => {
  setToken('original');
  const passwordResponse = Promise.withResolvers<Response>();
  const logoutResponse = Promise.withResolvers<Response>();
  fetcher
    .mockReturnValueOnce(passwordResponse.promise)
    .mockReturnValueOnce(logoutResponse.promise);
  const change = changeAccountPassword({
    oldPassword: 'previous',
    newPassword: 'replacement',
  });
  const logout = signOut();
  expect(getToken()).toBeUndefined();
  expect(
    new Headers(fetcher.mock.calls[1][1]?.headers).get('Authorization'),
  ).toBe('Bearer original');

  respond({ token: 'original' });
  await login({
    username: 'case',
    password: 'replacement',
    captchaId: 'captcha',
    captcha: '0123',
  });
  passwordResponse.resolve(
    Response.json({ code: 200, data: { token: 'rotated' } }),
  );
  await expect(change).rejects.toMatchObject({ reason: 'session_changed' });
  logoutResponse.resolve(Response.json({ code: 401 }, { status: 401 }));
  await expect(logout).rejects.toMatchObject({ status: 401 });
  expect(getToken()).toBe('original');
});

it('sends recovery credentials only in public POST bodies and clears the old session after redemption', async () => {
  setToken('stale');
  respond({ cooldownSeconds: 60 });
  expect(await requestPasswordRecovery('a@example.org')).toEqual({
    cooldownSeconds: 60,
  });
  respond(null);
  await validateRecoveryLink('mail-token');
  respond(null);
  await resetPassword({ token: 'mail-token', password: 'new-password' });
  expect(fetcher.mock.calls.map(([url]) => url)).toEqual([
    '/api/v1/password-recovery/requests',
    '/api/v1/password-recovery/validate',
    '/api/v1/password-recovery/reset',
  ]);
  for (const [, options] of fetcher.mock.calls) {
    expect(options?.method).toBe('POST');
    expect(new Headers(options?.headers).has('Authorization')).toBe(false);
  }
  expect(getToken()).toBeUndefined();
});

describe('authenticated landing and safe return paths', () => {
  it('falls back to the workbench without requiring a system-management permission', () => {
    expect(safeRedirect(undefined)).toBe('/workbench');
    expect(safeRedirect('https://outside.example/path')).toBe('/workbench');
    expect(safeRedirect('//outside.example/path')).toBe('/workbench');
    expect(safeRedirect('/user/mfa')).toBe('/workbench');
    expect(currentRedirect('')).toBe('/workbench');
  });

  it('preserves explicit application context while removing demo auto-entry', () => {
    expect(safeRedirect('/firemon/devices?id=fw-01&preview=1#objects')).toBe(
      '/firemon/devices?id=fw-01#objects',
    );
    expect(loginPath('?redirect=%2Fsystem%2Fusers%3FdepartmentId%3D3')).toBe(
      '/user/login?redirect=%2Fsystem%2Fusers%3FdepartmentId%3D3',
    );
  });
});
