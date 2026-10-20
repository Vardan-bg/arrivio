/**
 * Web clipboard. `navigator.clipboard` exists only in a secure context (HTTPS
 * or localhost); the dev app is served over plain HTTP on a LAN/Tailscale host,
 * where `navigator.clipboard` is undefined and expo-clipboard's web path throws
 * "Cannot read properties of undefined (reading 'writeText')". Fall back to a
 * hidden textarea + execCommand so copy still works there.
 */
export async function copyText(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && typeof navigator.clipboard?.writeText === 'function') {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Permission denied or a non-secure context despite the API existing.
    }
  }
  if (typeof document === 'undefined') return false;
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.top = '-1000px';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}
