/**
 * Local prototype fixture only. This module never sends credentials to Motor.
 * Tokens and MFA challenges live only in this module's memory and disappear
 * on a document reload. Production must replace these helpers with adapters.
 */
export interface CurrentUser {
  id: number;
  username: string;
  name: string;
  permissions: string[];
  roles: string[];
  avatar?: string;
  /** Explicit service-provided administrator claim; absent never means admin. */
  isAdmin?: boolean;
  /** Explicit service-provided work-order visibility; absent means own only. */
  changeOrderScope?: 'own' | 'all';
}

export interface DemoCaptcha {
  id: string;
  code: string;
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

export class SessionError extends Error {
  constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'SessionError';
  }
}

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

const demoUser: CurrentUser = {
  id: 1,
  username: 'admin',
  name: '林辰',
  permissions: ['*'],
  roles: ['admin'],
  isAdmin: true,
  changeOrderScope: 'all',
};

const demoOperator: CurrentUser = {
  id: 2,
  username: 'netops',
  name: '陈悦',
  permissions: [
    'network:firemon:list',
    'network:firemon:query',
    'network:firemon:config',
    'network:firemon:collect',
    'network:firemon:design',
    'network:deploy:list',
    'network:deploy:query',
    'network:deploy:create',
    'network:deploy:approve',
    'network:deploy:execute',
    'network:deploy:cancel',
    'network:deploy:retry',
  ],
  roles: ['operator'],
  isAdmin: false,
  changeOrderScope: 'own',
};
const demoAuditor: CurrentUser = {
  id: 3,
  username: 'auditor',
  name: '苏宁',
  permissions: ['system:audit:list'],
  roles: ['auditor'],
  isAdmin: false,
  changeOrderScope: 'own',
};
export type DemoIdentity = 'admin' | 'operator' | 'auditor';
const demoIdentities: Record<DemoIdentity, CurrentUser> = {
  admin: demoUser,
  operator: demoOperator,
  auditor: demoAuditor,
};
const initialRecoveryCodes: Record<number, { code: string; prefix: string }> = {
  1: { code: 'MOTOR-2026-LOCAL', prefix: 'D' },
  2: { code: 'MOTOR-2026-OPS', prefix: 'O' },
  3: { code: 'MOTOR-2026-AUDIT', prefix: 'A' },
};
let activeDemoUser = demoUser;

const captchaCodes = ['8246', '5719', '3068', '9427'];
let captchaSequence = 0;
let captcha: DemoCaptcha = { id: 'local-captcha-1', code: captchaCodes[0] };
let session: SessionState = { status: 'anonymous' };
let sessionRevision = 0;
let challengeSequence = 0;
interface DemoSecurityState {
  password: string;
  mfaEnabled: boolean;
  enabledAt: string | null;
  recoveryCodes: Set<string>;
}

// These records emulate per-account service state, never a second current identity.
const securityByActor = new Map<number, DemoSecurityState>(
  Object.values(demoIdentities).map((user) => [
    user.id,
    {
      password: 'Motor@2026',
      mfaEnabled: true,
      enabledAt: '2026-01-12T08:00:00+08:00',
      recoveryCodes: new Set([
        initialRecoveryCodes[user.id].code,
        ...Array.from(
          { length: 9 },
          (_, index) =>
            `${initialRecoveryCodes[user.id].prefix}0000000${(index + 2).toString().padStart(8, '0')}`,
        ),
      ]),
    },
  ]),
);

function actorSecurity(actorId = activeDemoUser.id): DemoSecurityState {
  const record = securityByActor.get(actorId);
  if (!record) throw new SessionError('unauthorized', '无法读取当前账号。');
  return record;
}

function cloneUser(): CurrentUser {
  return {
    ...activeDemoUser,
    permissions: [...activeDemoUser.permissions],
    roles: [...activeDemoUser.roles],
  };
}

function beginChallenge(user: CurrentUser = demoUser): MfaChallenge {
  activeDemoUser = user;
  challengeSequence += 1;
  const challenge: MfaChallenge = {
    id: `local-challenge-${challengeSequence}`,
    username: user.username,
    expiresAt: Date.now() + 5 * 60 * 1000,
  };
  sessionRevision += 1;
  session = { status: 'mfa_required', challenge };
  return { ...challenge };
}

export function getSessionState(): SessionState {
  if (session.status === 'mfa_required') {
    return { status: session.status, challenge: { ...session.challenge } };
  }
  return { ...session };
}

export function getAccessToken(): string | undefined {
  return session.status === 'authenticated' ? session.token : undefined;
}

export function getCaptcha(): DemoCaptcha {
  return { ...captcha };
}

export function refreshCaptcha(): DemoCaptcha {
  captchaSequence += 1;
  captcha = {
    id: `local-captcha-${captchaSequence + 1}`,
    code: captchaCodes[captchaSequence % captchaCodes.length],
  };
  return getCaptcha();
}

export async function login(input: LoginInput): Promise<LoginResult> {
  sessionRevision += 1;
  session = { status: 'anonymous' };
  const correctCaptcha =
    input.captchaId === captcha.id && input.captcha === captcha.code;
  // Each submitted captcha is consumed, including failed login attempts.
  refreshCaptcha();
  if (!correctCaptcha) {
    throw new SessionError(
      'captcha_invalid',
      '图形验证码不正确或已失效，请重新输入。',
    );
  }
  const user = Object.values(demoIdentities).find(
    (candidate) => candidate.username === input.username,
  );
  // Preserve password whitespace. Never trim or coerce credentials.
  if (!user || input.password !== actorSecurity(user.id).password) {
    throw new SessionError(
      'credentials_invalid',
      '用户名或密码错误，请重新输入。',
    );
  }
  activeDemoUser = user;
  if (!actorSecurity(user.id).mfaEnabled) {
    session = {
      status: 'authenticated',
      token: `local-demo-session-${sessionRevision}`,
    };
    return { status: 'authenticated' };
  }
  return { status: 'mfa_required', challenge: beginChallenge(user) };
}

export async function verifyMfa(input: MfaInput): Promise<void> {
  if (
    session.status !== 'mfa_required' ||
    session.challenge.id !== input.challengeId
  ) {
    throw new SessionError('challenge_missing', '验证会话已失效，请重新登录。');
  }
  if (session.challenge.expiresAt <= Date.now()) {
    sessionRevision += 1;
    session = { status: 'anonymous' };
    throw new SessionError('challenge_expired', '验证已超时，请重新登录。');
  }
  const valid =
    input.method === 'totp'
      ? /^\d{6}$/.test(input.code) && input.code === '001234'
      : actorSecurity().recoveryCodes.has(input.code);
  if (!valid) {
    throw new SessionError(
      'mfa_invalid',
      input.method === 'totp'
        ? '动态验证码不正确，请重新输入。'
        : '恢复码不正确，请检查后重试。',
    );
  }
  if (input.method === 'recovery')
    actorSecurity().recoveryCodes.delete(input.code);
  sessionRevision += 1;
  session = {
    status: 'authenticated',
    token: `local-demo-session-${sessionRevision}`,
  };
}

export async function getCurrentUser(): Promise<CurrentUser> {
  if (session.status !== 'authenticated') {
    throw new SessionError('unauthorized', '请先完成登录。');
  }
  return cloneUser();
}

/** Explicit screenshot/demo entry. Only call for protected routes with preview=1. */
export async function createDemoSession(
  identity: DemoIdentity = 'admin',
): Promise<CurrentUser> {
  activeDemoUser = demoIdentities[identity];
  sessionRevision += 1;
  session = {
    status: 'authenticated',
    token: `local-demo-session-${sessionRevision}`,
  };
  return getCurrentUser();
}

/** MFA preview creates only a pending challenge, never an authenticated user. */
export async function createDemoChallenge(): Promise<MfaChallenge> {
  if (
    session.status === 'mfa_required' &&
    session.challenge.expiresAt > Date.now()
  ) {
    return { ...session.challenge };
  }
  return beginChallenge();
}

export async function signOut(): Promise<void> {
  sessionRevision += 1;
  session = { status: 'anonymous' };
}

/** Fixture helpers used by /me adapters. Never persist credentials or secrets. */
export function assertDemoAuthenticated(): CurrentUser {
  if (session.status !== 'authenticated') {
    throw new SessionError('unauthorized', '登录状态已失效，请重新登录。');
  }
  return cloneUser();
}

export function checkDemoPassword(password: string): void {
  assertDemoAuthenticated();
  if (password !== actorSecurity().password) {
    throw new SessionError(
      'iam.password_invalid',
      '当前密码不正确，请检查后重试。',
    );
  }
}

export function updateDemoIdentity(input: {
  name: string;
  avatar?: string;
}): void {
  assertDemoAuthenticated();
  activeDemoUser.name = input.name;
  if (input.avatar !== undefined) activeDemoUser.avatar = input.avatar;
}

/** Mirrors PUT /me/password: install the fresh token atomically, stay signed in. */
export function rotateDemoPassword(oldPassword: string, newPassword: string) {
  checkDemoPassword(oldPassword);
  actorSecurity().password = newPassword;
  sessionRevision += 1;
  const token = `local-demo-session-${sessionRevision}`;
  session = { status: 'authenticated', token };
  return {
    token,
    expiresAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
  };
}

/** Proposed public reset preview only: revoke the session, do not sign in. */
export function resetDemoPassword(
  password: string,
  actorId = demoUser.id,
): void {
  actorSecurity(actorId).password = password;
  sessionRevision += 1;
  session = { status: 'anonymous' };
}

export function getDemoMfaSnapshot() {
  assertDemoAuthenticated();
  const security = actorSecurity();
  return {
    enabled: security.mfaEnabled,
    enabledAt: security.mfaEnabled ? security.enabledAt : null,
    recoveryCodesLeft: security.recoveryCodes.size,
  };
}

export function replaceDemoRecoveryCodes(codes: string[]): void {
  assertDemoAuthenticated();
  actorSecurity().recoveryCodes = new Set(codes);
}

export function setDemoMfaEnabled(enabled: boolean): void {
  assertDemoAuthenticated();
  const security = actorSecurity();
  security.mfaEnabled = enabled;
  security.enabledAt = enabled ? new Date().toISOString() : null;
  if (!enabled) security.recoveryCodes.clear();
}
