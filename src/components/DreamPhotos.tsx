import { Heart, Loader2, Plus } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useAuthedImage } from '../lib/authedImage';
import type { DreamPhoto, PaymentStatus, WallDreamPhoto } from '../types/bolao';
import { DreamPhotoEditor, type DreamEditorMode } from './DreamPhotoEditor';
import { DreamPhotoViewer, DreamThumb, dreamPhotoUrl } from './DreamPhotoViewer';

const BASE = '/api/me/photos';

interface PhotosInfo {
  enabled: boolean;
  wallEnabled: boolean;
  maxPerPerson: number;
  photos: DreamPhoto[];
}

interface DreamPhotosProps {
  token: string;
  poolId: number;
  paymentStatus: PaymentStatus;
  /** Changes when the admin changes the pool settings (reloads the card) */
  configVersion: string;
  /** Tells the page whether the card is shown (so the desktop side column only exists when needed) */
  onAvailableChange: (available: boolean) => void;
}

interface WallState {
  items: WallDreamPhoto[];
  hasMore: boolean;
  loading: boolean;
  loaded: boolean;
  error: string | null;
}

const EMPTY_WALL: WallState = { items: [], hasMore: false, loading: false, loaded: false, error: null };

/**
 * "Meus sonhos se eu ganhar": photos with the required comment "O que eu faria se ganhasse?".
 * Only after the Pix is paid. Mobile: a row of thumbnails that scrolls sideways; desktop: a 3-column grid.
 */
export function DreamPhotos({ token, poolId, paymentStatus, configVersion, onAvailableChange }: DreamPhotosProps) {
  const [info, setInfo] = useState<PhotosInfo | null>(null);
  const [tab, setTab] = useState<'mine' | 'wall'>('mine');
  const [wall, setWall] = useState<WallState>(EMPTY_WALL);
  const [editor, setEditor] = useState<{ mode: DreamEditorMode; photo?: DreamPhoto } | null>(null);
  const [viewer, setViewer] = useState<{ source: 'mine' | 'wall'; index: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const api = useCallback(
    async <T,>(method: string, path: string, body?: unknown): Promise<T> => {
      const res = await fetch(path, {
        method,
        headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
      });
      const data = (await res.json().catch(() => ({}))) as T & { error?: string };
      if (!res.ok) throw new Error(data.error || 'Não foi possível concluir. Tente novamente.');
      return data;
    },
    [token]
  );

  useEffect(() => {
    let alive = true;
    api<PhotosInfo>('GET', BASE)
      .then((data) => {
        if (!alive) return;
        setInfo(data);
        onAvailableChange(data.enabled);
        if (!data.wallEnabled) setTab('mine');
      })
      .catch(() => {
        if (!alive) return;
        setInfo(null);
        onAvailableChange(false);
      });
    setWall(EMPTY_WALL);
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, poolId, paymentStatus, configVersion]);

  // New pool or new login: close what was open
  useEffect(() => {
    setEditor(null);
    setViewer(null);
    setError(null);
  }, [poolId, token]);

  const loadWall = useCallback(
    async (reset: boolean) => {
      setWall((w) => ({ ...w, loading: true, error: null }));
      try {
        const offset = reset ? 0 : wall.items.length;
        const page = await api<{ enabled: boolean; items: WallDreamPhoto[]; hasMore: boolean }>('GET', `${BASE}/wall?offset=${offset}`);
        setWall((w) => ({
          items: reset ? page.items : [...w.items, ...page.items],
          hasMore: page.hasMore,
          loading: false,
          loaded: true,
          error: null,
        }));
      } catch (err) {
        setWall((w) => ({ ...w, loading: false, loaded: true, error: err instanceof Error ? err.message : 'Erro ao abrir o mural.' }));
      }
    },
    [api, wall.items.length]
  );

  useEffect(() => {
    if (tab === 'wall' && !wall.loaded && !wall.loading) void loadWall(true);
  }, [tab, wall.loaded, wall.loading, loadWall]);

  const editorPhoto = editor?.photo ?? null;
  const editorImage = useAuthedImage(editorPhoto ? dreamPhotoUrl(BASE, editorPhoto, 'full') : null, token);

  if (!info || !info.enabled) return null;

  const photos = info.photos;
  const isFull = photos.length >= info.maxPerPerson;

  async function handleSave(data: { caption?: string; imageData?: string; thumbData?: string }) {
    if (!editor) return;
    if (editor.mode === 'add') {
      const { photo } = await api<{ photo: DreamPhoto }>('POST', BASE, data);
      setInfo((cur) => (cur ? { ...cur, photos: [...cur.photos, photo] } : cur));
    } else if (editor.photo) {
      const { photo } = await api<{ photo: DreamPhoto }>('PATCH', `${BASE}/${editor.photo.id}`, data);
      setInfo((cur) => (cur ? { ...cur, photos: cur.photos.map((p) => (p.id === photo.id ? photo : p)) } : cur));
    }
    setWall(EMPTY_WALL);
    setEditor(null);
  }

  async function handleDelete(photo: DreamPhoto) {
    if (!window.confirm('Excluir esta foto? Esta ação não pode ser desfeita.')) return;
    setBusy(true);
    try {
      await api('DELETE', `${BASE}/${photo.id}`);
      const remaining = photos.filter((p) => p.id !== photo.id);
      setInfo((cur) => (cur ? { ...cur, photos: remaining } : cur));
      setWall(EMPTY_WALL);
      setViewer((v) => (v && remaining.length > 0 ? { ...v, index: Math.min(v.index, remaining.length - 1) } : null));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível excluir.');
    } finally {
      setBusy(false);
    }
  }

  const tileClass = 'h-20 w-20 shrink-0 lg:h-auto lg:w-auto lg:aspect-square';
  const viewerPhotos = viewer?.source === 'wall' ? wall.items : photos;

  return (
    <section className="rounded-2xl border border-slate-200/80 bg-white p-4" aria-label="Meus sonhos se eu ganhar">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 font-display text-base font-bold text-slate-900">
          <Heart className="h-5 w-5 text-[#00875A]" /> Meus sonhos se eu ganhar
        </h2>
        {tab === 'mine' && (
          <span className="text-xs text-slate-500 tabular-nums">
            {photos.length}/{info.maxPerPerson}
          </span>
        )}
      </div>

      {info.wallEnabled && (
        <div className="mb-3 grid grid-cols-2 rounded-xl bg-slate-100 p-1 text-xs font-medium">
          {(['mine', 'wall'] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTab(t)}
              className={`rounded-lg py-1.5 cursor-pointer ${tab === t ? 'bg-white text-emerald-800 shadow-sm' : 'text-slate-600 hover:text-slate-900'}`}
            >
              {t === 'mine' ? 'Minhas fotos' : 'Mural do bolão'}
            </button>
          ))}
        </div>
      )}

      {tab === 'mine' ? (
        <>
          <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 lg:grid lg:grid-cols-3 lg:overflow-visible">
            <button
              type="button"
              onClick={() => setEditor({ mode: 'add' })}
              disabled={isFull}
              className={`${tileClass} flex flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer`}
              aria-label="Adicionar foto"
            >
              <Plus className="h-6 w-6" />
              <span className="text-[11px] font-semibold">Adicionar</span>
            </button>
            {photos.map((p, i) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setViewer({ source: 'mine', index: i })}
                className={`${tileClass} rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 cursor-pointer`}
                aria-label={`Abrir foto: ${p.caption}`}
              >
                <DreamThumb base={BASE} photo={p} token={token} className="h-full w-full" />
              </button>
            ))}
          </div>
          <p className="mt-2 text-[11px] leading-relaxed text-slate-500">
            {photos.length === 0
              ? 'Adicione fotos do que você faria com o prêmio, cada uma com um comentário.'
              : isFull
                ? `Limite de ${info.maxPerPerson} fotos atingido. Toque numa foto para trocar ou excluir.`
                : 'Toque numa foto para ver ampliada, editar o texto, trocar ou excluir.'}
          </p>
        </>
      ) : (
        <>
          {wall.items.length > 0 && (
            <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 lg:grid lg:grid-cols-3 lg:overflow-visible">
              {wall.items.map((p, i) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setViewer({ source: 'wall', index: i })}
                  className={`${tileClass} relative rounded-xl cursor-pointer`}
                  aria-label={`Foto de ${p.displayName}: ${p.caption}`}
                >
                  <DreamThumb base={BASE} photo={p} token={token} className="h-full w-full" />
                  <span className="absolute inset-x-0 bottom-0 truncate rounded-b-xl bg-black/50 px-1 py-0.5 text-[10px] text-white">
                    {p.isYou ? 'Você' : p.displayName}
                  </span>
                </button>
              ))}
            </div>
          )}
          {wall.loading && (
            <p className="flex items-center gap-2 py-2 text-xs text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin" /> Carregando o mural...
            </p>
          )}
          {wall.error && <p className="py-2 text-xs text-red-600">{wall.error}</p>}
          {wall.loaded && !wall.loading && wall.items.length === 0 && !wall.error && (
            <p className="py-2 text-xs text-slate-500">Ninguém publicou fotos ainda. Seja o primeiro!</p>
          )}
          {wall.hasMore && !wall.loading && (
            <button
              type="button"
              onClick={() => void loadWall(false)}
              className="mt-2 w-full rounded-xl border border-slate-200 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Ver mais
            </button>
          )}
        </>
      )}

      {error && <p className="mt-2 text-xs text-red-600">{error}</p>}

      {/* Opened over the whole page (the desktop side column is sticky and would keep them under the header) */}
      {viewer &&
        viewerPhotos[viewer.index] &&
        createPortal(
        <DreamPhotoViewer
          base={BASE}
          photos={viewerPhotos}
          index={viewer.index}
          token={token}
          onIndexChange={(index) => setViewer((v) => (v ? { ...v, index } : v))}
          onClose={() => setViewer(null)}
          busy={busy}
          {...(viewer.source === 'mine'
            ? {
                onEditCaption: (p) => setEditor({ mode: 'caption', photo: p }),
                onReplace: (p) => setEditor({ mode: 'replace', photo: p }),
                onDelete: (p) => void handleDelete(p),
              }
            : {})}
        />,
          document.body
        )}

      {editor &&
        createPortal(
        <DreamPhotoEditor
          key={`${editor.mode}-${editor.photo?.id ?? 'new'}`}
          mode={editor.mode}
          initialCaption={editor.photo?.caption ?? ''}
          currentImageSrc={editorPhoto ? editorImage.src : null}
          wallEnabled={info.wallEnabled}
          onCancel={() => setEditor(null)}
          onSave={handleSave}
        />,
          document.body
        )}
    </section>
  );
}
