interface Envelope<T> {
  code: number;
  msg: string;
  reason?: string;
  requestId?: string;
  fields?: Record<string, string>;
  data?: T;
}

export class MotorApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly reason: string,
    message: string,
    public readonly requestId?: string,
    public readonly fields?: Record<string, string>,
  ) {
    super(message);
    this.name = 'MotorApiError';
  }
}

const tokenKey = 'motor.accessToken';
let sessionGeneration = 0;

export function getSessionGeneration(): number {
  return sessionGeneration;
}

export function getToken(): string | undefined {
  return sessionStorage.getItem(tokenKey) || undefined;
}

export function setToken(token?: string): void {
  if (token) sessionStorage.setItem(tokenKey, token);
  else sessionStorage.removeItem(tokenKey);
  sessionGeneration++;
}

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD';
  body?: unknown;
  query?: object;
  signal?: AbortSignal;
  headers?: HeadersInit;
  skipAuth?: boolean;
}

export async function request<T>(
  path: string,
  options: RequestOptions = {},
): Promise<T> {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(options.query ?? {})) {
    if (value !== undefined && value !== null && value !== '')
      params.set(key, String(value));
  }
  const suffix =
    params.size > 0 ? `${path.includes('?') ? '&' : '?'}${params}` : '';
  const headers = new Headers(options.headers);
  headers.set('Accept', 'application/json');
  const token = options.skipAuth ? undefined : getToken();
  const generation = sessionGeneration;
  if (token) headers.set('Authorization', `Bearer ${token}`);
  const form = options.body instanceof FormData;
  if (options.body !== undefined && !form)
    headers.set('Content-Type', 'application/json');
  const response = await fetch(`/api/v1${path}${suffix}`, {
    method: options.method ?? 'GET',
    headers,
    body: form ? (options.body as FormData) : JSON.stringify(options.body),
    signal: options.signal,
    credentials: 'same-origin',
    cache: 'no-store',
  });
  const envelope: Envelope<T> | undefined = await response
    .json()
    .catch(() => undefined);
  if (!response.ok || !envelope || envelope.code !== 200) {
    if (
      response.status === 401 &&
      token &&
      generation === sessionGeneration &&
      getToken() === token
    ) {
      setToken();
      window.dispatchEvent(new Event('motor:session-expired'));
    }
    throw new MotorApiError(
      response.status,
      envelope?.reason ?? 'invalid_response',
      envelope?.msg || '无法读取 Motor 响应，请稍后重试',
      envelope?.requestId,
      envelope?.fields,
    );
  }
  return envelope.data as T;
}
