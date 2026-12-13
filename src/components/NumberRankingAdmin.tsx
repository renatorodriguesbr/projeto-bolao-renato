import { BarChart3, EyeOff, Loader2, RefreshCw } from 'lucide-react';
import { useState } from 'react';
import { formatDateTimeBR, padDezena } from '../lib/format';
import type { NumberFrequencyItem, NumberRanking } from '../types/bolao';

interface NumberRankingAdminProps {
  adminToken: string;
  poolHeader: string;
  /** Ranking currently published to participants (null = not visible to them) */
  published: NumberRanking | null;
  /** Live counts of the selected pool, for the preview */
  frequencies: NumberFrequencyItem[];
  onChanged: (message: string) => void;
}

/** Admin: organizes the most suggested numbers of the selected pool and publishes the list to paid participants. */
export function NumberRankingAdmin({ adminToken, poolHeader, published, frequencies, onChanged }: NumberRankingAdminProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const preview = frequencies.filter((f) => f.paidVotes > 0);

  async function send(method: 'POST' | 'DELETE') {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/admin/number-ranking', {
        method,
        headers: { Authorization: `Bearer ${adminToken}`, 'X-Pool-Id': poolHeader },
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        setError(data.error || 'Não foi possível atualizar o ranking.');
        return;
      }
      onChanged(
        method === 'POST'
          ? 'Ranking organizado e publicado para os participantes com Pix confirmado.'
          : 'Ranking ocultado da área dos participantes.'
      );
    } catch {
      setError('Erro de conexão ao atualizar o ranking.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-4 mb-6">
      <div className="flex items-start gap-3">
        <BarChart3 className="w-5 h-5 text-[#00875A] shrink-0 mt-0.5" />
        <div>
          <h3 className="font-semibold text-slate-900">Números mais sugeridos</h3>
          <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
            Organiza as dezenas escolhidas pelos participantes pagos deste bolão, da mais repetida para a menos
            repetida, e mostra a lista na área logada, abaixo dos números de cada um. Só quem tem o Pix confirmado vê.
          </p>
        </div>
      </div>

      <div className="text-xs rounded-xl bg-slate-50 border border-slate-200 p-3">
        {published ? (
          <span className="text-emerald-800">
            <strong>Publicado</strong> em {formatDateTimeBR(published.publishedAt)}, com as escolhas de{' '}
            {published.basedOnParticipants} participante{published.basedOnParticipants === 1 ? '' : 's'}. Novos
            números só entram quando você clicar em atualizar.
          </span>
        ) : (
          <span className="text-slate-600">Ainda não publicado: os participantes não veem o ranking.</span>
        )}
      </div>

      <div>
        <p className="text-xs font-medium text-slate-700 mb-2">Prévia com os dados de agora</p>
        {preview.length === 0 ? (
          <p className="text-xs text-slate-500">Nenhum participante pago enviou números ainda.</p>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {preview.map((f, index) => (
              <span
                key={f.number}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs"
                title={`${index + 1}º lugar`}
              >
                <span className="font-mono font-bold tabular-nums text-slate-900">{padDezena(f.number)}</span>
                <span className="text-slate-500 tabular-nums">×{f.paidVotes}</span>
              </span>
            ))}
          </div>
        )}
      </div>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => send('POST')}
          className="h-10 px-4 rounded-xl bg-[#00875A] hover:bg-[#00734C] text-white text-sm font-semibold flex items-center gap-2 cursor-pointer disabled:opacity-60"
        >
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
          {published ? 'Atualizar e publicar ranking' : 'Organizar e publicar ranking'}
        </button>
        {published && (
          <button
            type="button"
            disabled={busy}
            onClick={() => send('DELETE')}
            className="h-10 px-4 rounded-xl border border-slate-300 hover:bg-slate-50 text-sm font-semibold text-slate-700 flex items-center gap-2 cursor-pointer disabled:opacity-60"
          >
            <EyeOff className="w-4 h-4" />
            Ocultar dos participantes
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
