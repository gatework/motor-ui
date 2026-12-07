import { getToken, MotorApiError, request, setToken } from './http';

export interface CurrentUser {
  id: number;
  username: string;
  name: string;
  permissions: string[];
  roles: string[];
  avatar?: string;
  isAdmin?: boolean;
  changeOrderScope?: 'own' | 'all';
}

export interface Captcha {
  id: string;
  image: string;
}

export interface MfaChallenge {
  id: string;
  username: string;
  expiresAt: number;
}

export type SessionState =
  | { status: 'anonymous' }
  | { status: 'mfa_required'; challenge: MfaChallenge }
  | { status: 'authenticated'; token: string };

export interface LoginInput {
  username: string;
  password: string;
  captchaId: string;
  captcha: string;
}

export type LoginResult =
  | { status: 'mfa_required'; challenge: MfaChallenge }
  | { status: 'authenticated' };

export interface MfaInput {
  challengeId: string;
  method: 'totp' | 'recovery';
  code: string;
}

const challengeKey = 'motor.mfaChallenge';
export const getAccessToken = getToken;

export function getSessionState(): SessionState {
  const token = getToken();
  if (token) return { status: 'authenticated', token };
  const stored = sessionStorage.getItem(challengeKey);
  if (stored) {
    try {
      const challenge: MfaChallenge = JSON.parse(stored);
      if (challenge.id && Number.isFinite(challenge.expiresAt))
        return { status: 'mfa_required', challenge };
    } catch {
      sessionStorage.removeItem(challengeKey);
    }
  }
  return { status: 'anonymous' };
}

export function clearSession(): void {
  setToken();
  sessionStorage.removeItem(challengeKey);
}

export function getCaptcha(): Promise<Captcha> {
  return request('/captcha', { skipAuth: true });
}

export async function login(input: LoginInput): Promise<LoginResult> {
  clearSession();
  const result = await request<
    | { mfaRequired: true; challengeToken: string; expiresIn: number }
    | { mfaRequired?: false; token: string }
  >('/session', { method: 'POST', body: input, skipAuth: true });
  if (result.mfaRequired) {
    const challenge = {
      id: result.challengeToken,
      username: input.username,
      expiresAt: Date.now() + result.expiresIn * 1000,
    };
    sessionStorage.setItem(challengeKey, JSON.stringify(challenge));
    return { status: 'mfa_required', challenge };
  }
  setToken(result.token);
  return { status: 'authenticated' };
}

export async function verifyMfa(input: MfaInput): Promise<void> {
  const body = {
    challengeToken: input.challengeId,
    [input.method === 'recovery' ? 'recoveryCode' : 'code']: input.code,
  };
  const result = await request<{ token: string }>('/session/mfa', {
    method: 'POST',
    body,
    skipAuth: true,
  });
  sessionStorage.removeItem(challengeKey);
  setToken(result.token);
}

export async function getCurrentUser(): Promise<CurrentUser> {
  if (!getToken()) throw new MotorApiError(401, 'unauthenticated', '请先登录');
  const { userId, isAdministrator, ...data } = await request<
    Omit<CurrentUser, 'id' | 'isAdmin'> & {
      userId: number;
      isAdministrator: boolean;
    }
  >('/me');
  return { ...data, id: userId, isAdmin: isAdministrator };
}

export async function signOut(): Promise<void> {
  // The request captures the outgoing token before local credentials are cleared.
  const revocation = getToken()
    ? request('/session', { method: 'DELETE' })
    : undefined;
  clearSession();
  await revocation;
}
