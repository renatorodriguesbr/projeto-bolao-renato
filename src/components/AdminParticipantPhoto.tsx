import { Loader2, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { AvatarCircle } from './ProfileAvatar';

// Photos already downloaded while the admin area is open ("<pool>|<phone>" -> temporary browser URL)
const photoCache = new Map<string, string>();

/** Forgets every downloaded photo (called when the admin logs out or closes the area). */
export function clearAdminPhotoCache() {
  for (const url of photoCache.values()) URL.revokeObjectURL(url);
  photoCache.clear();
}

interface AdminParticipantPhotoProps {
  adminToken: string;
  poolHeader: string;
  phone: string;
  fullName: string;
  hasPhoto: boolean;
}

/** Small round photo in the admin participants table; click opens it larger. Loaded only when visible. */
export function AdminParticipantPhoto({ adminToken, poolHeader, phone, fullName, hasPhoto }: AdminParticipantPhotoProps) {
  const cacheKey = `${poolHeader}|${phone}`;
  const [url, setUrl] = useState<string | null>(() => photoCache.get(cacheKey) ?? null);
  const [visible, setVisible] = useState(false);
  const [zoomed, setZoomed] = useState(false);
  const holderRef = useRef<HTMLSpanElement>(null);

  // Wait until the row is on screen before downloading
  useEffect(() => {
    if (!hasPhoto || url) return;
    const el = holderRef.current;
    if (!el) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        setVisible(true);
        observer.disconnect();
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [hasPhoto, url]);

  useEffect(() => {
    if (!hasPhoto || url || !visible) return;
    let cancelled = false;
    fetch(`/api/admin/participants/${encodeURIComponent(phone)}/photo`, {
      headers: { Authorization: `Bearer ${adminToken}`, 'X-Pool-Id': poolHeader },
    })
      .then((res) => (res.ok ? res.blob() : null))
      .then((blob) => {
        if (!blob || cancelled) return;
        const objectUrl = URL.createObjectURL(blob);
        photoCache.set(cacheKey, objectUrl);
        setUrl(objectUrl);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [hasPhoto, url, visible, phone, adminToken, poolHeader, cacheKey]);

  // Esc closes the enlarged photo
  useEffect(() => {
    if (!zoomed) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setZoomed(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [zoomed]);

  if (!hasPhoto) {
    return <AvatarCircle fullName={fullName} photoUrl={null} sizeClass="w-9 h-9" textClass="text-xs" />;
  }

  return (
    <>
      <span ref={holderRef} className="inline-flex">
        {url ? (
          <button
            type="button"
            onClick={() => setZoomed(true)}
            aria-label={`Ampliar foto de ${fullName}`}
            className="rounded-full cursor-zoom-in focus:outline-none focus:ring-2 focus:ring-emerald-500"
          >
            <AvatarCircle fullName={fullName} photoUrl={url} sizeClass="w-9 h-9" textClass="text-xs" />
          </button>
        ) : (
          <span className="w-9 h-9 rounded-full bg-slate-100 border border-slate-200 flex items-center justify-center">
            <Loader2 className="w-4 h-4 text-slate-400 animate-spin" />
          </span>
        )}
      </span>

      {zoomed && url && (
        <div
          className="fixed inset-0 z-[70] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label={`Foto de ${fullName}`}
          onClick={() => setZoomed(false)}
        >
          <div className="relative bg-white rounded-2xl p-3 shadow-2xl max-w-sm w-full" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => setZoomed(false)}
              aria-label="Fechar foto"
              className="absolute -top-3 -right-3 w-10 h-10 rounded-full bg-white shadow-md border border-slate-200 flex items-center justify-center cursor-pointer hover:bg-slate-50"
            >
              <X className="w-5 h-5 text-slate-700" />
            </button>
            <img src={url} alt={`Foto de ${fullName}`} className="w-full aspect-square object-cover rounded-xl" />
            <p className="mt-2 text-center text-sm font-semibold text-slate-900">{fullName}</p>
          </div>
        </div>
      )}
    </>
  );
}
