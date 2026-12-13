import { Loader2, ShieldCheck } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';

interface SecuritySettingsAdminProps {
  adminToken: string;
  sseMaxPerIp: number;
  onChanged: (message: string) => void;
}

/** Admin (all pools): how many real-time connections one internet connection may keep open. */
export function SecuritySettingsAdmin({ adminToken, sseMaxPerIp, onChanged }: SecuritySettingsAdminProps) {
  const [value, setValue] = useState(String(sseMaxPerIp));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => setValue(String(sseMaxPerIp)), [sseMaxPerIp]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const parsed = Number(value);
    if (!Number.isInteger(parsed) || parsed < 5 || parsed > 100) {
      setError('Informe um número inteiro entre 5 e 100.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/admin/security', {
        method: 'PUT',
        headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ sseMaxPerIp: parsed }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(data.error || 'Não foi possível salvar.');
        return;
      }
      onChanged(`Limite salvo: até ${parsed} conexões em tempo real por pessoa.`);
    } catch {
      setError('Erro de conexão ao salvar.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="max-w-md rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-3 mb-6">
      <div className="flex items-start gap-3">
        <ShieldCheck className="w-5 h-5 text-[#00875A] shrink-0 mt-0.5" />
        <div>
          <h4 className="text-sm font-bold text-slate-900">Segurança: conexões em tempo real</h4>
          <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
            Quantas telas abertas cada pessoa (cada conexão de internet) pode manter atualizando sozinhas. Quem passar do
            limite continua usando o app normalmente, só precisa recarregar a página para ver novidades. Vale para todos
            os bolões. Padrão: 10.
          </p>
        </div>
      </div>
      <div className="flex items-end gap-2">
        <div className="flex-1">
          <label htmlFor="sse-max" className="block text-xs font-medium text-slate-700 mb-1">
            Conexões por pessoa (5 a 100)
          </label>
          <input
            id="sse-max"
            type="number"
            min={5}
            max={100}
            step={1}
            required
            value={value}
            onChange={(e) => setValue(e.target.value)}
            className="w-full h-11 px-3.5 rounded-xl border border-slate-300 text-sm"
          />
        </div>
        <button
          type="submit"
          disabled={busy}
          className="h-11 px-5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold cursor-pointer disabled:opacity-60 flex items-center gap-2"
        >
          {busy && <Loader2 className="w-4 h-4 animate-spin" />}
          Salvar
        </button>
      </div>
      {error && (
        <div role="alert" className="p-3 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800">
          {error}
        </div>
      )}
    </form>
  );
}
