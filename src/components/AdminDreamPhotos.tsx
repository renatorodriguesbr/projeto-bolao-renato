import { Loader2, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { DreamPhoto } from '../types/bolao';
import { DreamPhotoViewer, DreamThumb } from './DreamPhotoViewer';

const BASE = '/api/admin/photos';

interface AdminDreamPhotosProps {
  adminToken: string;
  poolHeader: string;
  phone: string;
  fullName: string;
  onClose: () => void;
  /** After a photo was removed (refreshes the counts) */
  onRemoved: (message: string) => void;
}

/** Admin: gallery of one participant's "Meus sonhos" photos (view enlarged, remove improper ones). */
export function AdminDreamPhotos({ adminToken, poolHeader, phone, fullName, onClose, onRemoved }: AdminDreamPhotosProps) {
  const [photos, setPhotos] = useState<DreamPhoto[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [viewIndex, setViewIndex] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const headers = { Authorization: `Bearer ${adminToken}`, 'X-Pool-Id': poolHeader };

  useEffect(() => {
    let alive = true;
    fetch(`/api/admin/participants/${encodeURIComponent(phone)}/photos`, { headers })
      .then(async (r) => {
        const data = (await r.json().catch(() => ({}))) as { photos?: DreamPhoto[]; error?: string };
        if (!alive) return;
        if (r.ok) setPhotos(data.photos ?? []);
        else setError(data.error || 'Não foi possível carregar as fotos.');
      })
      .catch(() => alive && setError('Erro de conexão.'));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phone, adminToken, poolHeader]);

  useEffect(() => {
    if (viewIndex !== null) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [viewIndex, onClose]);

  async function handleDelete(photo: DreamPhoto) {
    if (!window.confirm(`Excluir esta foto de ${fullName}? Esta ação não pode ser desfeita.`)) return;
    setBusy(true);
    try {
      const res = await fetch(`${BASE}/${photo.id}`, { method: 'DELETE', headers });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        window.alert(data.error || 'Não foi possível excluir.');
        return;
      }
      const remaining = (photos ?? []).filter((p) => p.id !== photo.id);
      setPhotos(remaining);
      setViewIndex((i) => (i !== null && remaining.length > 0 ? Math.min(i, remaining.length - 1) : null));
      onRemoved(`Foto de ${fullName} excluída.`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[75] flex items-center justify-center bg-slate-900/50 p-4" onClick={onClose}>
      <div
        className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white p-4 shadow-2xl sm:p-5"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={`Fotos de ${fullName}`}
      >
        <div className="mb-3 flex items-center justify-between gap-3">
          <h3 className="font-display text-base font-bold text-slate-900">Fotos de {fullName}</h3>
          <button type="button" onClick={onClose} className="rounded-full p-1.5 hover:bg-slate-100 cursor-pointer" aria-label="Fechar">
            <X className="h-5 w-5" />
          </button>
        </div>
        {error && <p className="text-sm text-red-600">{error}</p>}
        {!photos && !error && (
          <p className="flex items-center gap-2 text-sm text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin" /> Carregando...
          </p>
        )}
        {photos && photos.length === 0 && <p className="text-sm text-slate-500">Nenhuma foto enviada.</p>}
        {photos && photos.length > 0 && (
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {photos.map((p, i) => (
              <li key={p.id}>
                <button type="button" onClick={() => setViewIndex(i)} className="block w-full text-left cursor-pointer">
                  <DreamThumb base={BASE} photo={p} token={adminToken} poolHeader={poolHeader} className="aspect-square w-full" />
                  <p className="mt-1 line-clamp-2 text-xs text-slate-700">{p.caption}</p>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {photos && viewIndex !== null && photos[viewIndex] && (
        <div onClick={(e) => e.stopPropagation()}>
          <DreamPhotoViewer
            base={BASE}
            photos={photos.map((p) => ({ ...p, displayName: fullName }))}
            index={viewIndex}
            token={adminToken}
            poolHeader={poolHeader}
            onIndexChange={setViewIndex}
            onClose={() => setViewIndex(null)}
            onDelete={(p) => void handleDelete(p)}
            busy={busy}
          />
        </div>
      )}
    </div>
  );
}
