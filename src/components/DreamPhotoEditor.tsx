import { ImagePlus, Loader2, X } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { prepareDreamPhoto } from '../lib/image';

export type DreamEditorMode = 'add' | 'replace' | 'caption';

interface DreamPhotoEditorProps {
  mode: DreamEditorMode;
  /** Current comment (replace / caption modes) */
  initialCaption?: string;
  /** Current image shown while nothing new was chosen (replace / caption modes) */
  currentImageSrc?: string | null;
  wallEnabled: boolean;
  onCancel: () => void;
  /** Saves; throws an Error with a friendly message when the server refuses */
  onSave: (data: { caption?: string; imageData?: string; thumbData?: string }) => Promise<void>;
}

const MAX_CAPTION = 200;

const TITLES: Record<DreamEditorMode, string> = {
  add: 'Adicionar foto',
  replace: 'Trocar foto',
  caption: 'Editar texto',
};

/** Form to add a photo, replace its image or edit its comment ("O que eu faria se ganhasse?"). */
export function DreamPhotoEditor({ mode, initialCaption = '', currentImageSrc = null, wallEnabled, onCancel, onSave }: DreamPhotoEditorProps) {
  const [caption, setCaption] = useState(initialCaption);
  const [prepared, setPrepared] = useState<{ imageData: string; thumbData: string } | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const needsImage = mode !== 'caption';
  const needsCaption = mode !== 'replace';

  // Adding or replacing starts by choosing the picture
  useEffect(() => {
    if (needsImage) fileRef.current?.click();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !saving && onCancel();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [saving, onCancel]);

  async function handleFile(file: File | undefined) {
    if (!file) return;
    setPreparing(true);
    setError(null);
    try {
      setPrepared(await prepareDreamPhoto(file));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível usar esta foto.');
    } finally {
      setPreparing(false);
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const text = caption.trim();
    if (needsImage && !prepared) {
      setError('Escolha uma foto.');
      return;
    }
    if (needsCaption && text.length < 3) {
      setError('Escreva o que você faria se ganhasse (pelo menos 3 letras).');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onSave({
        ...(needsCaption ? { caption: text } : {}),
        ...(needsImage && prepared ? prepared : {}),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível salvar.');
      setSaving(false);
    }
  }

  const previewSrc = prepared?.imageData ?? currentImageSrc;

  return (
    <div className="fixed inset-0 z-[85] flex items-end justify-center bg-slate-900/50 sm:items-center sm:p-4" onClick={() => !saving && onCancel()}>
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="max-h-[92vh] w-full max-w-md overflow-y-auto rounded-t-2xl bg-white p-4 shadow-2xl sm:rounded-2xl sm:p-5"
        role="dialog"
        aria-modal="true"
        aria-label={TITLES[mode]}
      >
        <div className="mb-3 flex items-center justify-between">
          <h3 className="font-display text-lg font-bold text-slate-900">{TITLES[mode]}</h3>
          <button type="button" onClick={onCancel} disabled={saving} className="rounded-full p-1.5 hover:bg-slate-100 cursor-pointer" aria-label="Fechar">
            <X className="h-5 w-5" />
          </button>
        </div>

        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            void handleFile(e.target.files?.[0]);
            e.target.value = '';
          }}
        />

        <div className="relative flex aspect-[4/3] w-full items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
          {preparing ? (
            <span className="flex items-center gap-2 text-sm text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin" /> Preparando a foto...
            </span>
          ) : previewSrc ? (
            <img src={previewSrc} alt="Prévia da foto" className="h-full w-full object-contain" />
          ) : (
            <span className="text-sm text-slate-400">Nenhuma foto escolhida</span>
          )}
        </div>
        {needsImage && (
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            disabled={preparing || saving}
            className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl border border-emerald-300 bg-emerald-50 py-2.5 text-sm font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-60 cursor-pointer"
          >
            <ImagePlus className="h-4 w-4" />
            {prepared ? 'Escolher outra foto' : 'Escolher foto'}
          </button>
        )}

        {needsCaption && (
          <div className="mt-4">
            <label htmlFor="dream-caption" className="mb-1 block text-sm font-semibold text-slate-800">
              O que eu faria se ganhasse? <span className="text-red-600">*</span>
            </label>
            <textarea
              id="dream-caption"
              value={caption}
              onChange={(e) => setCaption(e.target.value.slice(0, MAX_CAPTION))}
              rows={3}
              required
              placeholder="Ex.: Levaria a família para conhecer a praia de Jericoacoara."
              className="w-full resize-none rounded-xl border border-slate-300 px-3 py-2 text-base focus:outline-none focus:ring-2 focus:ring-emerald-500 sm:text-sm"
            />
            <p className="text-right text-[11px] text-slate-400 tabular-nums">
              {caption.length}/{MAX_CAPTION}
            </p>
          </div>
        )}

        <p className="mt-2 text-[11px] leading-relaxed text-slate-500">
          {wallEnabled
            ? 'Suas fotos são vistas por você, pelo organizador e pelos participantes pagos deste bolão (mural).'
            : 'Suas fotos são vistas só por você e pelo organizador do bolão.'}{' '}
          A foto é reduzida no seu celular antes de enviar.
        </p>

        {error && (
          <div role="alert" className="mt-3 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">
            {error}
          </div>
        )}

        <button
          type="submit"
          disabled={saving || preparing}
          className="mt-4 flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#00875A] text-sm font-semibold text-white hover:bg-[#007a51] disabled:opacity-60 cursor-pointer"
        >
          {saving && <Loader2 className="h-4 w-4 animate-spin" />}
          Salvar
        </button>
      </form>
    </div>
  );
}
