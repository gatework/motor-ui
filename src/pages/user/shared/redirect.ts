const defaultTarget = '/workbench';

/** Only accept same-origin application paths and remove the demo auto-entry flag. */
export function safeRedirect(value: string | null | undefined): string {
  if (!value?.startsWith('/') || value.startsWith('//')) return defaultTarget;
  try {
    const origin =
      typeof window === 'undefined'
        ? 'https://motor.local'
        : window.location.origin;
    const parsed = new URL(value, origin);
    if (parsed.origin !== origin || parsed.pathname.startsWith('/user/')) {
      return defaultTarget;
    }
    parsed.searchParams.delete('preview');
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return defaultTarget;
  }
}

export function currentRedirect(search: string): string {
  return safeRedirect(new URLSearchParams(search).get('redirect'));
}

export function loginPath(search: string): string {
  const target = currentRedirect(search);
  return `/user/login?redirect=${encodeURIComponent(target)}`;
}
