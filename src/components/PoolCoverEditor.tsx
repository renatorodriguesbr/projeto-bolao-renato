import { ImagePlus, Loader2, Trash2 } from 'lucide-react';
import { useRef, useState, type ChangeEvent } from 'react';
import { resizeToCoverJpeg } from '../lib/image';

interface PoolCoverEditorProps {
  adminToken: string;
  poolHeader: string;
  coverUrl: string | null;
  onChanged: () => void;
}

/** Admin: cover image of the selected pool, shown at the top of that pool's link page. */
export function PoolCoverEditor({ adminToken, poolHeader, coverUrl, onChanged }: PoolCoverEditorProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send(method: 'PUT' | 'DELETE', imageData?: string) {
    const res = await fetch('/api/admin/pool-cover', {
      method,
      headers: { Authorization: `Bearer ${adminToken}`, 'X-Pool-Id': poolHeader, 'Content-Type': 'application/json' },
      body: imageData ? JSON.stringify({ imageData }) : undefined,
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) throw new Error(data.error || 'Não foi possível salvar a capa.');
  }

  async function handleFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);
    setBusy(true);
    try {
      await send('PUT', await resizeToCoverJpeg(file));
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível salvar a capa.');
    } finally {
      setBusy(false);
    }
  }

  async function handleRemove() {
    setError(null);
    setBusy(true);
    try {
      await send('DELETE');
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível remover a capa.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-xl border border-slate-200 p-4 space-y-3">
      <div>
        <p className="text-xs font-medium text-slate-700">Imagem de capa do link</p>
        <p className="text-[11px] text-slate-500">
          Aparece no topo da página de entrada deste bolão. A imagem é recortada em formato paisagem (16:9).
        </p>
      </div>
      <div className="relative aspect-video w-full max-w-md rounded-lg overflow-hidden bg-slate-100 border border-slate-200">
        {coverUrl ? (
          <img src={coverUrl} alt="Capa atual do bolão" className="w-full h-full object-cover" />
        ) : (
          <div className="w-full h-full flex items-center justify-center text-xs text-slate-500 text-center px-4">
            Sem capa própria: o link usa a imagem padrão.
          </div>
        )}
        {busy && (
          <span className="absolute inset-0 bg-white/70 flex items-center justify-center">
            <Loader2 className="w-6 h-6 text-emerald-700 animate-spin" />
          </span>
        )}
      </div>
      <input ref={inputRef} type="file" accept="image/*" onChange={handleFile} className="hidden" />
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => inputRef.current?.click()}
          className="h-10 px-4 rounded-xl border border-slate-300 hover:bg-slate-50 text-sm font-semibold text-slate-800 flex items-center gap-2 cursor-pointer disabled:opacity-60"
        >
          <ImagePlus className="w-4 h-4" />
          {coverUrl ? 'Trocar imagem' : 'Enviar imagem'}
        </button>
        {coverUrl && (
          <button
            type="button"
            disabled={busy}
            onClick={handleRemove}
            className="h-10 px-4 rounded-xl text-sm font-medium text-red-600 hover:bg-red-50 flex items-center gap-2 cursor-pointer disabled:opacity-60"
          >
            <Trash2 className="w-4 h-4" />
            Remover capa
          </button>
        )}
      </div>
      {error && (
        <div role="alert" className="p-3 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800">
          {error}
        </div>
      )}
    </div>
  );
}
