import { ChevronLeft, ChevronRight, ImageOff, Loader2, Pencil, RefreshCw, Trash2, X } from 'lucide-react';
import { useEffect } from 'react';
import { useAuthedImage } from '../lib/authedImage';
import type { DreamPhoto } from '../types/bolao';

/** Address of one image of a photo; `base` is /api/me/photos (participant) or /api/admin/photos (admin). */
export function dreamPhotoUrl(base: string, photo: Pick<DreamPhoto, 'id' | 'version'>, kind: 'thumb' | 'full'): string {
  return `${base}/${photo.id}/${kind}?v=${photo.version}`;
}

interface DreamThumbProps {
  base: string;
  photo: Pick<DreamPhoto, 'id' | 'version' | 'caption'>;
  token: string;
  poolHeader?: string;
  className?: string;
}

/** Small square image of a photo (loaded with the login token, kept in cache). */
export function DreamThumb({ base, photo, token, poolHeader, className = '' }: DreamThumbProps) {
  const { src, failed } = useAuthedImage(dreamPhotoUrl(base, photo, 'thumb'), token, poolHeader);
  return (
    <span className={`block overflow-hidden rounded-xl bg-slate-100 ${className}`}>
      {src ? (
        <img src={src} alt={photo.caption} className="h-full w-full object-cover" draggable={false} />
      ) : (
        <span className="flex h-full w-full items-center justify-center text-slate-400">
          {failed ? <ImageOff className="h-5 w-5" /> : <Loader2 className="h-4 w-4 animate-spin" />}
        </span>
      )}
    </span>
  );
}

export interface ViewerPhoto extends DreamPhoto {
  /** Shown on the wall and in the admin ("Maria S.") */
  displayName?: string;
}

interface DreamPhotoViewerProps {
  base: string;
  photos: ViewerPhoto[];
  index: number;
  token: string;
  poolHeader?: string;
  onIndexChange: (index: number) => void;
  onClose: () => void;
  /** Only for the owner (participant) */
  onEditCaption?: (photo: ViewerPhoto) => void;
  onReplace?: (photo: ViewerPhoto) => void;
  /** Owner or admin */
  onDelete?: (photo: ViewerPhoto) => void;
  busy?: boolean;
}

/** Enlarged photo in full screen, with its comment, previous/next and the allowed actions. */
export function DreamPhotoViewer({
  base,
  photos,
  index,
  token,
  poolHeader,
  onIndexChange,
  onClose,
  onEditCaption,
  onReplace,
  onDelete,
  busy = false,
}: DreamPhotoViewerProps) {
  const photo = photos[index];
  const { src, failed } = useAuthedImage(photo ? dreamPhotoUrl(base, photo, 'full') : null, token, poolHeader);
  const hasPrev = index > 0;
  const hasNext = index < photos.length - 1;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowLeft' && hasPrev) onIndexChange(index - 1);
      if (e.key === 'ArrowRight' && hasNext) onIndexChange(index + 1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [index, hasPrev, hasNext, onClose, onIndexChange]);

  if (!photo) return null;

  return (
    <div className="fixed inset-0 z-[80] flex flex-col bg-slate-950/95 text-white" role="dialog" aria-modal="true" aria-label="Foto ampliada">
      <div className="flex items-center justify-between gap-3 px-4 py-3">
        <p className="text-sm text-slate-300 tabular-nums">
          {photo.displayName ? <strong className="text-white">{photo.displayName} · </strong> : null}
          {index + 1} de {photos.length}
        </p>
        <button type="button" onClick={onClose} className="rounded-full p-2 hover:bg-white/10 cursor-pointer" aria-label="Fechar foto">
          <X className="h-6 w-6" />
        </button>
      </div>

      <div className="relative flex min-h-0 flex-1 items-center justify-center px-2">
        {src ? (
          <img src={src} alt={photo.caption} className="max-h-full max-w-full rounded-lg object-contain" />
        ) : failed ? (
          <p className="flex items-center gap-2 text-sm text-slate-300">
            <ImageOff className="h-5 w-5" /> Não foi possível abrir a foto.
          </p>
        ) : (
          <Loader2 className="h-8 w-8 animate-spin text-slate-300" />
        )}
        {hasPrev && (
          <button
            type="button"
            onClick={() => onIndexChange(index - 1)}
            className="absolute left-2 top-1/2 -translate-y-1/2 rounded-full bg-black/40 p-2 hover:bg-black/60 cursor-pointer"
            aria-label="Foto anterior"
          >
            <ChevronLeft className="h-6 w-6" />
          </button>
        )}
        {hasNext && (
          <button
            type="button"
            onClick={() => onIndexChange(index + 1)}
            className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full bg-black/40 p-2 hover:bg-black/60 cursor-pointer"
            aria-label="Próxima foto"
          >
            <ChevronRight className="h-6 w-6" />
          </button>
        )}
      </div>

      <div className="mx-auto w-full max-w-2xl space-y-3 px-4 pt-3 pb-6">
        <p className="text-[11px] uppercase tracking-wide text-emerald-300">O que eu faria se ganhasse</p>
        <p className="whitespace-pre-wrap break-words text-base leading-relaxed">{photo.caption}</p>
        {(onEditCaption || onReplace || onDelete) && (
          <div className="flex flex-wrap gap-2 pt-1">
            {onEditCaption && (
              <button
                type="button"
                disabled={busy}
                onClick={() => onEditCaption(photo)}
                className="flex items-center gap-1.5 rounded-xl bg-white/10 px-3.5 py-2 text-sm font-medium hover:bg-white/20 disabled:opacity-50 cursor-pointer"
              >
                <Pencil className="h-4 w-4" /> Editar texto
              </button>
            )}
            {onReplace && (
              <button
                type="button"
                disabled={busy}
                onClick={() => onReplace(photo)}
                className="flex items-center gap-1.5 rounded-xl bg-white/10 px-3.5 py-2 text-sm font-medium hover:bg-white/20 disabled:opacity-50 cursor-pointer"
              >
                <RefreshCw className="h-4 w-4" /> Trocar foto
              </button>
            )}
            {onDelete && (
              <button
                type="button"
                disabled={busy}
                onClick={() => onDelete(photo)}
                className="flex items-center gap-1.5 rounded-xl bg-red-500/20 px-3.5 py-2 text-sm font-medium text-red-100 hover:bg-red-500/30 disabled:opacity-50 cursor-pointer"
              >
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />} Excluir
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
