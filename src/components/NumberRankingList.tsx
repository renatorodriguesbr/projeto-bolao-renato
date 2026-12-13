import { BarChart3 } from 'lucide-react';
import { formatDateTimeBR, padDezena } from '../lib/format';
import type { NumberRanking } from '../types/bolao';

interface NumberRankingListProps {
  ranking: NumberRanking;
  /** Numbers of the person viewing, highlighted in the list */
  highlight?: number[];
}

/** Numbers most suggested by the pool's paid participants, most chosen first. */
export function NumberRankingList({ ranking, highlight = [] }: NumberRankingListProps) {
  const mine = new Set(highlight);
  const maxVotes = ranking.items[0]?.votes ?? 0;

  return (
    <div className="rounded-2xl border border-slate-200/80 p-4 sm:p-5 space-y-4">
      <div className="flex items-start gap-3">
        <div className="w-10 h-10 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-center shrink-0">
          <BarChart3 className="w-5 h-5 text-[#00875A]" />
        </div>
        <div>
          <h3 className="font-display text-lg font-bold text-slate-900">Números mais sugeridos do bolão</h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Escolhas de {ranking.basedOnParticipants} participante{ranking.basedOnParticipants === 1 ? '' : 's'} com
            Pix confirmado · atualizado em {formatDateTimeBR(ranking.publishedAt)}
          </p>
        </div>
      </div>

      {ranking.items.length === 0 ? (
        <p className="text-sm text-slate-600">Ainda não há números enviados por participantes pagos.</p>
      ) : (
        <ol className="space-y-1.5">
          {ranking.items.map((item, index) => {
            const isMine = mine.has(item.number);
            return (
              <li key={item.number} className="flex items-center gap-3">
                <span className="w-7 text-right text-xs text-slate-500 tabular-nums shrink-0">{index + 1}º</span>
                <span
                  className={`w-9 h-9 rounded-full font-mono text-sm font-bold tabular-nums flex items-center justify-center shrink-0 ${
                    isMine
                      ? 'bg-gradient-to-br from-[#059669] to-[#006B47] text-white'
                      : 'bg-slate-100 text-slate-800 border border-slate-200'
                  }`}
                  title={isMine ? 'Você também escolheu este número' : undefined}
                >
                  {padDezena(item.number)}
                </span>
                <span className="flex-1 h-2 rounded-full bg-slate-100 overflow-hidden">
                  <span
                    className="block h-full rounded-full bg-emerald-500"
                    style={{ width: `${maxVotes > 0 ? Math.max(4, (item.votes / maxVotes) * 100) : 0}%` }}
                  />
                </span>
                <span className="w-16 text-right text-xs text-slate-600 tabular-nums shrink-0">
                  {item.votes} {item.votes === 1 ? 'voto' : 'votos'}
                </span>
              </li>
            );
          })}
        </ol>
      )}
      {highlight.length > 0 && ranking.items.length > 0 && (
        <p className="text-[11px] text-slate-500">Em verde: números que você também escolheu.</p>
      )}
    </div>
  );
}
