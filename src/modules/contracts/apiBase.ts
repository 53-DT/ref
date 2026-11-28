const SERVER_URL_KEY = 'deckfiles_companion_server_url';

export function isPackagedTvOrigin(): boolean {
  if (typeof window === 'undefined') return false;
  return window.location.protocol === 'file:';
}

export function getCompanionServerUrl(): string {
  if (typeof window === 'undefined') return '';
  return (window.localStorage.getItem(SERVER_URL_KEY) ?? '').trim().replace(/\/+$/, '');
}

export function setCompanionServerUrl(url: string): string {
  const normalized = url.trim().replace(/\/+$/, '');
  if (typeof window !== 'undefined') {
    if (normalized) {
      window.localStorage.setItem(SERVER_URL_KEY, normalized);
    } else {
      window.localStorage.removeItem(SERVER_URL_KEY);
    }
  }
  return normalized;
}

export function apiUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  const base = isPackagedTvOrigin() ? getCompanionServerUrl() : '';
  return base ? `${base}${path}` : path;
}
