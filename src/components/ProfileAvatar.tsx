import { Camera, ImagePlus, Loader2, Trash2, X } from 'lucide-react';
import { useRef, useState, type ChangeEvent } from 'react';
import { formatPhoneDisplay } from '../lib/format';
import { resizeToSquareJpeg } from '../lib/image';

function initialsOf(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  const first = parts[0]?.[0] ?? '';
  const last = parts.length > 1 ? parts[parts.length - 1][0] : '';
  return (first + last).toUpperCase() || '?';
}

interface AvatarCircleProps {
  fullName: string;
  photoUrl: string | null;
  sizeClass: string;
  textClass: string;
}

/** Round photo, or the person's initials when there is no photo yet. */
export function AvatarCircle({ fullName, photoUrl, sizeClass, textClass }: AvatarCircleProps) {
  if (photoUrl) {
    return (
      <img
        src={photoUrl}
        alt={`Foto de ${fullName}`}
        className={`${sizeClass} rounded-full object-cover border border-slate-200 shrink-0`}
      />
    );
  }
  return (
    <span
      aria-hidden="true"
      className={`${sizeClass} ${textClass} rounded-full bg-emerald-100 text-emerald-800 font-semibold flex items-center justify-center border border-emerald-200 shrink-0`}
    >
      {initialsOf(fullName)}
    </span>
  );
}

interface ProfileModalProps {
  isOpen: boolean;
  onClose: () => void;
  fullName: string;
  phone: string;
  photoUrl: string | null;
  token: string;
  onPhotoChanged: (photoUrl: string | null) => void;
}

/** "Meu perfil": take or pick a photo (resized on the phone before upload) or remove it. */
export function ProfileModal({ isOpen, onClose, fullName, phone, photoUrl, token, onPhotoChanged }: ProfileModalProps) {
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  async function handleFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);
    setBusy(true);
    try {
      const imageData = await resizeToSquareJpeg(file);
      const res = await fetch('/api/me/photo', {
        method: 'PUT',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ imageData }),
      });
      const data = (await res.json()) as { photo?: string; error?: string };
      if (!res.ok || !data.photo) {
        setError(data.error || 'Não foi possível salvar a foto.');
        return;
      }
      onPhotoChanged(data.photo);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível processar a foto.');
    } finally {
      setBusy(false);
    }
  }

  async function handleRemove() {
    setError(null);
    setBusy(true);
    try {
      const res = await fetch('/api/me/photo', {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        setError('Não foi possível remover a foto.');
        return;
      }
      onPhotoChanged(null);
    } catch {
      setError('Erro de conexão ao remover a foto.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="profile-title"
    >
      <div className="bg-white w-full sm:max-w-sm rounded-t-3xl sm:rounded-2xl shadow-xl">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <h2 id="profile-title" className="font-display text-lg font-bold text-slate-900">
            Meu perfil
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar meu perfil"
            className="w-11 h-11 rounded-xl hover:bg-slate-100 flex items-center justify-center cursor-pointer"
          >
            <X className="w-5 h-5 text-slate-700" />
          </button>
        </div>

        <div className="p-5 space-y-5">
          <div className="flex flex-col items-center text-center gap-3">
            <div className="relative">
              <AvatarCircle fullName={fullName} photoUrl={photoUrl} sizeClass="w-28 h-28" textClass="text-3xl" />
              {busy && (
                <span className="absolute inset-0 rounded-full bg-white/70 flex items-center justify-center">
                  <Loader2 className="w-6 h-6 text-emerald-700 animate-spin" />
                </span>
              )}
            </div>
            <div>
              <p className="font-semibold text-slate-900">{fullName}</p>
              <p className="text-xs text-slate-500 font-mono tabular-nums">{formatPhoneDisplay(phone)}</p>
            </div>
          </div>

          <input
            ref={cameraInputRef}
            type="file"
            accept="image/*"
            capture="user"
            onChange={handleFile}
            className="hidden"
          />
          <input ref={galleryInputRef} type="file" accept="image/*" onChange={handleFile} className="hidden" />

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => cameraInputRef.current?.click()}
              className="h-11 rounded-xl bg-[#00875A] hover:bg-[#00734C] text-white text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
            >
              <Camera className="w-4 h-4" />
              Tirar foto
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => galleryInputRef.current?.click()}
              className="h-11 rounded-xl border border-slate-300 hover:bg-slate-50 text-sm font-semibold text-slate-800 flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
            >
              <ImagePlus className="w-4 h-4" />
              Galeria
            </button>
          </div>

          {photoUrl && (
            <button
              type="button"
              disabled={busy}
              onClick={handleRemove}
              className="w-full h-10 rounded-xl text-sm font-medium text-red-600 hover:bg-red-50 flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
            >
              <Trash2 className="w-4 h-4" />
              Remover foto
            </button>
          )}

          {error && (
            <div role="alert" className="p-3 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800">
              {error}
            </div>
          )}

          <p className="text-[11px] text-slate-500 text-center">
            Sua foto aparece para você e para o organizador do bolão, para ajudar a identificar os participantes. Ela é
            reduzida no celular antes do envio.
          </p>
        </div>
      </div>
    </div>
  );
}
