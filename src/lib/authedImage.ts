import { useEffect, useState } from 'react';

/**
 * Images that need the login token (they cannot go in a plain <img src>): fetched once with the token,
 * kept as a local address for the rest of the visit. Addresses carry ?v=<version>, and the server lets
 * the browser cache them, so opening the same photo again costs no traffic.
 */
const loaded = new Map<string, Promise<string>>();

export function loadAuthedImage(url: string, headers: Record<string, string>): Promise<string> {
  let pending = loaded.get(url);
  if (!pending) {
    pending = fetch(url, { headers }).then(async (res) => {
      if (!res.ok) throw new Error('Foto indisponível.');
      return URL.createObjectURL(await res.blob());
    });
    pending.catch(() => loaded.delete(url));
    loaded.set(url, pending);
  }
  return pending;
}

/** Forget every loaded image (on sign-out or when switching pools). */
export function clearAuthedImages() {
  for (const pending of loaded.values()) {
    pending.then((objectUrl) => URL.revokeObjectURL(objectUrl)).catch(() => undefined);
  }
  loaded.clear();
}

/** Local address of an image that needs the token (null while loading or on error). */
export function useAuthedImage(url: string | null, token: string, poolHeader?: string): { src: string | null; failed: boolean } {
  const [state, setState] = useState<{ url: string | null; src: string | null; failed: boolean }>({
    url: null,
    src: null,
    failed: false,
  });
  useEffect(() => {
    if (!url) return;
    let alive = true;
    const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
    if (poolHeader) headers['X-Pool-Id'] = poolHeader;
    loadAuthedImage(url, headers)
      .then((src) => alive && setState({ url, src, failed: false }))
      .catch(() => alive && setState({ url, src: null, failed: true }));
    return () => {
      alive = false;
    };
  }, [url, token, poolHeader]);
  return state.url === url ? { src: state.src, failed: state.failed } : { src: null, failed: false };
}
