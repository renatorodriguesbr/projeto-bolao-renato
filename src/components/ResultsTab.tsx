import { CheckCircle2, Ticket, Trophy } from 'lucide-react';
import { useMemo } from 'react';
import { formatDateTimeBR, padDezena } from '../lib/format';
import type { PoolSummaryResponse } from '../types/bolao';

interface ResultsTabProps {
  summary: PoolSummaryResponse;
}

function getPrizeLabel(hits: number): string | null {
  if (hits === 6) return 'Sena!';
  if (hits === 5) return 'Quina!';
  if (hits === 4) return 'Quadra!';
  return null;
}

export function ResultsTab({ summary }: ResultsTabProps) {
  const { config, officialGames } = summary;
  const drawnNumbers = config.drawnNumbers;
  const hasOfficialDraw = drawnNumbers.length > 0;

  const activeDrawSet = useMemo(() => new Set(drawnNumbers), [drawnNumbers]);

  const stats = useMemo(() => {
    let totalHits = 0;
    let bestHits = 0;

    for (const game of officialGames) {
      const hits = game.numbers.filter((n) => activeDrawSet.has(n)).length;
      totalHits += hits;
      if (hits > bestHits) bestHits = hits;
    }

    return { totalHits, bestHits };
  }, [officialGames, activeDrawSet]);

  return (
    <div className="space-y-5">
      {/* Top Section: Official Drawn Numbers published strictly by Admin */}
      <section className="bg-white rounded-2xl border border-slate-200/80 p-5 sm:p-7 space-y-5">
        <div className="pb-5 border-b border-slate-100">
          <p className="text-xs font-medium text-emerald-700">
            {hasOfficialDraw
              ? `Resultado publicado pelo organizador${config.drawnUpdatedAt ? ` · ${formatDateTimeBR(config.drawnUpdatedAt)}` : ''}`
              : 'Aguardando publicação oficial do organizador'}
          </p>
          <h2 className="font-display text-xl sm:text-2xl font-bold text-slate-900 mt-0.5">
            Números Sorteados
          </h2>
          <p className="text-sm text-slate-600 mt-1">
            Confira as dezenas oficiais divulgadas pelo administrador. Os números que acertamos aparecem destacados em verde abaixo.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-5">
          <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
            {Array.from({ length: 6 }, (_, idx) => {
              const value = drawnNumbers[idx];
              return value !== undefined ? (
                <div
                  key={idx}
                  className="w-12 h-12 sm:w-14 sm:h-14 rounded-full bg-gradient-to-br from-[#059669] to-[#006B47] text-white font-mono text-lg sm:text-xl font-bold tabular-nums flex items-center justify-center shadow-sm"
                >
                  {padDezena(value)}
                </div>
              ) : (
                <div
                  key={idx}
                  className="w-12 h-12 sm:w-14 sm:h-14 rounded-full border-2 border-dashed border-slate-300 bg-slate-50 text-slate-400 font-mono text-sm font-medium flex items-center justify-center"
                >
                  --
                </div>
              );
            })}
          </div>

          {hasOfficialDraw && (
            <div className="flex items-center gap-5 shrink-0">
              <div>
                <p className="text-xs text-slate-500">Maior acerto</p>
                <p className="font-mono text-xl font-bold text-emerald-700 tabular-nums flex items-center gap-1.5">
                  {stats.bestHits >= 4 && <Trophy className="w-4 h-4 text-amber-600" />}
                  <span>
                    {stats.bestHits} {stats.bestHits === 1 ? 'número' : 'números'}
                  </span>
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Total marcados</p>
                <p className="font-mono text-xl font-bold text-slate-900 tabular-nums">
                  {stats.totalHits}
                </p>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Bottom Section: Same structure & numbers as GamesTab, highlighting matched numbers in green */}
      <section className="bg-white rounded-2xl border border-slate-200/80 p-5 sm:p-7">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-slate-100">
          <div>
            <h3 className="font-display text-lg sm:text-xl font-bold text-slate-900">
              Conferência por Jogo
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Mesma lista dos jogos realizados com os acertos marcados em verde.
            </p>
          </div>
          <span className="font-mono text-xs font-semibold text-slate-600 tabular-nums">
            {officialGames.length} {officialGames.length === 1 ? 'jogo conferido' : 'jogos conferidos'}
          </span>
        </div>

        {officialGames.length === 0 ? (
          <div className="py-10 px-4 mt-4 rounded-xl bg-slate-50 border border-slate-200/70 text-center space-y-2">
            <Ticket className="w-6 h-6 text-slate-400 mx-auto" />
            <p className="text-sm font-semibold text-slate-800">
              Nenhum jogo lançado ainda para conferir
            </p>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Assim que os bilhetes do bolão forem registrados na aba Jogos, todos aparecerão aqui para conferência automática.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100 mt-2">
            {officialGames.map((game, idx) => {
              const gameNumber = String(officialGames.length - idx).padStart(2, '0');
              const matchedCount = game.numbers.filter((n) => activeDrawSet.has(n)).length;
              const prize = getPrizeLabel(matchedCount);

              return (
                <article key={game.id} className="py-5 first:pt-4 last:pb-1 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <span className="font-display text-base font-bold text-slate-900">
                        Jogo {gameNumber}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">{game.dezenasCount} dezenas</span>
                      <span aria-hidden="true">·</span>
                      <span
                        className={
                          game.status === 'registered'
                            ? 'text-slate-700 font-medium'
                            : 'text-slate-500'
                        }
                      >
                        {game.status === 'registered' ? 'Registrado na Caixa' : 'Desdobramento gerado'}
                      </span>
                      {game.ticketCode && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono text-slate-500">Bilhete {game.ticketCode}</span>
                        </>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 font-mono text-xs font-bold tabular-nums">
                      {matchedCount > 0 ? (
                        <span className="text-[#00875A] flex items-center gap-1">
                          <CheckCircle2 className="w-4 h-4" />
                          <span>
                            {matchedCount} {matchedCount === 1 ? 'marcado' : 'marcados'}
                            {prize ? ` · ${prize}` : ''}
                          </span>
                        </span>
                      ) : (
                        <span className="text-slate-400">
                          {hasOfficialDraw ? '0 marcados' : 'Aguardando sorteio'}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Numbers with green highlight for matched hits */}
                  <div className="flex flex-wrap items-center gap-2">
                    {game.numbers.map((num) => {
                      const isHit = activeDrawSet.has(num);
                      return (
                        <span
                          key={num}
                          className={`w-10 h-10 sm:w-11 sm:h-11 rounded-full font-mono text-sm font-bold tabular-nums flex items-center justify-center transition-colors ${
                            isHit
                              ? 'bg-[#00875A] text-white ring-2 ring-emerald-200 shadow-sm'
                              : 'bg-slate-100 border border-slate-200 text-slate-500'
                          }`}
                        >
                          {padDezena(num)}
                        </span>
                      );
                    })}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
