import { Heart, Loader2 } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import type { PhotoSettings, PhotoUsage } from '../types/bolao';

interface PhotoSettingsAdminProps {
  adminToken: string;
  poolHeader: string;
  poolTitle: string;
  settings: PhotoSettings;
  usage: PhotoUsage;
  /** Photos of the selected pool */
  poolPhotos: number;
  onChanged: (message: string) => void;
}

const PER_PERSON_PRESETS = [5, 10, 15, 20];
const TOTAL_PRESETS = [500, 1000, 2000, 5000];

function formatMb(bytes: number): string {
  const mb = bytes / (1024 * 1024);
  return mb < 0.1 ? 'menos de 0,1 MB' : `${mb.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} MB`;
}

/** Admin: "Meus sonhos" photos settings (per pool) and the app-wide safety cap, with the space used. */
export function PhotoSettingsAdmin({ adminToken, poolHeader, poolTitle, settings, usage, poolPhotos, onChanged }: PhotoSettingsAdminProps) {
  const [enabled, setEnabled] = useState(settings.enabled);
  const [wallEnabled, setWallEnabled] = useState(settings.wallEnabled);
  const [maxPerPerson, setMaxPerPerson] = useState(String(settings.maxPerPerson));
  const [totalCap, setTotalCap] = useState(String(settings.totalCap));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setEnabled(settings.enabled);
    setWallEnabled(settings.wallEnabled);
    setMaxPerPerson(String(settings.maxPerPerson));
    setTotalCap(String(settings.totalCap));
  }, [settings.enabled, settings.wallEnabled, settings.maxPerPerson, settings.totalCap]);

  const usedPct = Math.min(100, Math.round((usage.total / Math.max(1, settings.totalCap)) * 100));

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const body = { enabled, wallEnabled, maxPerPerson: Number(maxPerPerson), totalCap: Number(totalCap) };
    if (!Number.isInteger(body.maxPerPerson) || body.maxPerPerson < 1 || body.maxPerPerson > 20) {
      setError('Fotos por pessoa: um número inteiro de 1 a 20.');
      return;
    }
    if (!Number.isInteger(body.totalCap) || body.totalCap < 100 || body.totalCap > 5000) {
      setError('Limite total do app: um número inteiro de 100 a 5000.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/admin/photo-settings', {
        method: 'PUT',
        headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json', 'X-Pool-Id': poolHeader },
        body: JSON.stringify(body),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(data.error || 'Não foi possível salvar.');
        return;
      }
      onChanged(
        `Fotos salvas para "${poolTitle}": ${body.enabled ? `ligadas, até ${body.maxPerPerson} por pessoa` : 'desligadas'}` +
          `${body.enabled ? (body.wallEnabled ? ', mural ligado' : ', mural desligado') : ''}.`
      );
    } catch {
      setError('Erro de conexão ao salvar.');
    } finally {
      setBusy(false);
    }
  }

  const presetClass = (active: boolean) =>
    `px-2.5 py-1 rounded-full text-[11px] border cursor-pointer ${
      active ? 'bg-[#00875A] border-[#00875A] text-white' : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
    }`;

  return (
    <form onSubmit={handleSubmit} className="max-w-xl rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-5">
      <div className="flex items-start gap-3">
        <Heart className="w-5 h-5 text-[#00875A] shrink-0 mt-0.5" />
        <div>
          <h4 className="text-sm font-bold text-slate-900">Fotos "O que eu faria se ganhasse?"</h4>
          <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
            Participantes pagos adicionam fotos com um comentário. As opções abaixo valem para o bolão <strong>{poolTitle}</strong>;
            o limite total vale para o app inteiro. Para ver ou excluir as fotos de alguém, use o botão 📷 na lista de participantes.
          </p>
        </div>
      </div>

      <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 text-xs text-slate-700 space-y-1.5">
        <p>
          Fotos no app: <strong className="tabular-nums">{usage.total}</strong> de {settings.totalCap} (cerca de {formatMb(usage.bytes)}) ·
          neste bolão: <strong className="tabular-nums">{poolPhotos}</strong>
        </p>
        <div className="h-2 rounded-full bg-slate-200 overflow-hidden" aria-hidden="true">
          <div className={`h-full ${usedPct >= 90 ? 'bg-amber-500' : 'bg-[#00875A]'}`} style={{ width: `${usedPct}%` }} />
        </div>
      </div>

      <label className="flex items-start gap-3 rounded-xl border border-slate-200 p-3 cursor-pointer">
        <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} className="mt-0.5 w-4 h-4 accent-[#00875A]" />
        <span className="text-xs text-slate-700 leading-relaxed">
          <strong className="text-slate-900">Fotos ligadas neste bolão.</strong> Desligado: o cartão "Meus sonhos" some para os participantes
          (as fotos já enviadas ficam guardadas).
        </span>
      </label>

      <label className={`flex items-start gap-3 rounded-xl border border-slate-200 p-3 cursor-pointer ${enabled ? '' : 'opacity-50'}`}>
        <input
          type="checkbox"
          checked={wallEnabled}
          disabled={!enabled}
          onChange={(e) => setWallEnabled(e.target.checked)}
          className="mt-0.5 w-4 h-4 accent-[#00875A]"
        />
        <span className="text-xs text-slate-700 leading-relaxed">
          <strong className="text-slate-900">Mural dos sonhos.</strong> Os participantes pagos deste bolão veem as fotos uns dos outros, com nome
          curto (ex.: "Maria S."). Desligado: cada um vê só as próprias fotos.
        </span>
      </label>

      <div className="grid sm:grid-cols-2 gap-4">
        <div>
          <label htmlFor="photos-per-person" className="block text-xs font-medium text-slate-700 mb-1">
            Fotos por pessoa (neste bolão)
          </label>
          <input
            id="photos-per-person"
            type="number"
            min={1}
            max={20}
            required
            value={maxPerPerson}
            onChange={(e) => setMaxPerPerson(e.target.value)}
            className="w-full h-11 px-3.5 rounded-xl border border-slate-300 text-sm"
          />
          <div className="flex flex-wrap gap-1.5 mt-1.5">
            {PER_PERSON_PRESETS.map((v) => (
              <button key={v} type="button" onClick={() => setMaxPerPerson(String(v))} className={presetClass(maxPerPerson === String(v))}>
                {v}
              </button>
            ))}
          </div>
        </div>
        <div>
          <label htmlFor="photos-total" className="block text-xs font-medium text-slate-700 mb-1">
            Limite total do app (todos os bolões)
          </label>
          <input
            id="photos-total"
            type="number"
            min={100}
            max={5000}
            required
            value={totalCap}
            onChange={(e) => setTotalCap(e.target.value)}
            className="w-full h-11 px-3.5 rounded-xl border border-slate-300 text-sm"
          />
          <div className="flex flex-wrap gap-1.5 mt-1.5">
            {TOTAL_PRESETS.map((v) => (
              <button key={v} type="button" onClick={() => setTotalCap(String(v))} className={presetClass(totalCap === String(v))}>
                {v}
              </button>
            ))}
          </div>
        </div>
      </div>
      <p className="text-[11px] text-slate-500 -mt-2">
        Trava contra estourar o banco gratuito: cada foto ocupa cerca de 100 KB, então 1.000 fotos ≈ 100 MB. Ao atingir o limite, novos envios
        param com um aviso amigável.
      </p>

      {error && (
        <div role="alert" className="p-3 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800">
          {error}
        </div>
      )}
      <button
        type="submit"
        disabled={busy}
        className="h-11 px-5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold cursor-pointer disabled:opacity-60 flex items-center gap-2"
      >
        {busy && <Loader2 className="w-4 h-4 animate-spin" />}
        Salvar configurações das fotos
      </button>
    </form>
  );
}
