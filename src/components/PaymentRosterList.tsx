import { CheckCircle2, Clock, Users } from 'lucide-react';
import type { PaymentRoster, PaymentRosterEntry } from '../types/bolao';

function NameChips({ entries, tone }: { entries: PaymentRosterEntry[]; tone: 'paid' | 'unpaid' }) {
  const base =
    tone === 'paid'
      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
      : 'bg-amber-50 border-amber-200 text-amber-900';
  return (
    <ul className="flex flex-wrap gap-1.5">
      {entries.map((e, i) => (
        <li key={`${e.displayName}-${i}`} className={`px-2.5 py-1 rounded-lg border text-xs font-medium ${base}`}>
          {e.displayName}
          {e.isYou && <span className="font-semibold"> (você)</span>}
        </li>
      ))}
    </ul>
  );
}

/** Read-only list of who paid / who didn't in the participant's pool (no actions, for reference only). */
export function PaymentRosterList({ roster }: { roster: PaymentRoster }) {
  return (
    <div className="pt-5 border-t border-slate-100 space-y-4">
      <div className="flex items-start gap-2.5">
        <Users className="w-5 h-5 text-slate-600 shrink-0 mt-0.5" />
        <div>
          <h3 className="text-sm font-semibold text-slate-900">Situação dos pagamentos deste bolão</h3>
          <p className="text-xs text-slate-500 mt-0.5">Lista só para consulta. Atualiza sozinha quando alguém paga.</p>
        </div>
      </div>

      {roster.paid && (
        <div className="space-y-2">
          <p className="text-xs font-semibold text-emerald-800 flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4" /> Já pagaram ({roster.paid.length})
          </p>
          {roster.paid.length > 0 ? (
            <NameChips entries={roster.paid} tone="paid" />
          ) : (
            <p className="text-xs text-slate-500">Ninguém confirmou o pagamento ainda.</p>
          )}
        </div>
      )}

      <div className="space-y-2">
        <p className="text-xs font-semibold text-amber-800 flex items-center gap-1.5">
          <Clock className="w-4 h-4" /> Ainda não pagaram ({roster.unpaid.length})
        </p>
        {roster.unpaid.length > 0 ? (
          <NameChips entries={roster.unpaid} tone="unpaid" />
        ) : (
          <p className="text-xs text-slate-500">Todos os cadastrados já pagaram.</p>
        )}
      </div>
    </div>
  );
}
