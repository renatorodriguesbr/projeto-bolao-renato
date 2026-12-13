import { Loader2, Users } from 'lucide-react';
import { useState } from 'react';

interface PaymentRosterAdminProps {
  adminToken: string;
  poolHeader: string;
  enabled: boolean;
  onChanged: (message: string) => void;
}

/** Admin, per pool: shows or hides the "who paid / who didn't" list in the participants' Pix tab. */
export function PaymentRosterAdmin({ adminToken, poolHeader, enabled, onChanged }: PaymentRosterAdminProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function toggle() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/admin/payment-roster', {
        method: 'PUT',
        headers: { Authorization: `Bearer ${adminToken}`, 'X-Pool-Id': poolHeader, 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: !enabled }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        setError(data.error || 'Não foi possível alterar a lista de pagamentos.');
        return;
      }
      onChanged(
        !enabled
          ? 'Lista de pagamentos ligada: os participantes deste bolão já podem consultar na aba Pagamento Pix.'
          : 'Lista de pagamentos desligada para os participantes deste bolão.'
      );
    } catch {
      setError('Erro de conexão ao alterar a lista de pagamentos.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-3 mb-6">
      <div className="flex items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          <Users className="w-5 h-5 text-[#00875A] shrink-0 mt-0.5" />
          <div>
            <h3 className="font-semibold text-slate-900">Lista de pagamentos para os participantes</h3>
            <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
              Na aba Pagamento Pix, quem ainda não pagou vê só quem também não pagou. Quem já pagou vê quem pagou e quem
              não pagou. Só nome e inicial do sobrenome, sem telefone nem números. Vale só para este bolão.
            </p>
          </div>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={enabled}
          aria-label="Mostrar lista de pagamentos aos participantes"
          disabled={busy}
          onClick={toggle}
          className={`relative shrink-0 w-12 h-7 rounded-full transition-colors cursor-pointer disabled:opacity-60 ${
            enabled ? 'bg-[#00875A]' : 'bg-slate-300'
          }`}
        >
          <span
            className={`absolute top-1 left-1 w-5 h-5 rounded-full bg-white shadow transition-transform flex items-center justify-center ${
              enabled ? 'translate-x-5' : ''
            }`}
          >
            {busy && <Loader2 className="w-3 h-3 animate-spin text-slate-500" />}
          </span>
        </button>
      </div>
      <p className={`text-xs font-medium ${enabled ? 'text-emerald-700' : 'text-slate-500'}`}>
        {enabled ? 'Ligado: os participantes deste bolão veem a lista.' : 'Desligado: a lista não aparece para ninguém.'}
      </p>
      {error && (
        <div role="alert" className="p-3 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800">
          {error}
        </div>
      )}
    </div>
  );
}
