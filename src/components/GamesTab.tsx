import { CheckCircle2, FileCheck2, Ticket, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { formatDateTimeBR, padDezena } from '../lib/format';
import type { PoolSummaryResponse } from '../types/bolao';

interface GamesTabProps {
  summary: PoolSummaryResponse;
}

function getPrizeLabel(hits: number): string | null {
  if (hits === 6) return 'Sena!';
  if (hits === 5) return 'Quina!';
  if (hits === 4) return 'Quadra!';
  return null;
}

export function GamesTab({ summary }: GamesTabProps) {
  const [previewReceipt, setPreviewReceipt] = useState<{
    image: string;
    code: string | null;
    numbers: number[];
    label: string;
  } | null>(null);
  const [highlightDrawn, setHighlightDrawn] = useState(true);

  const { officialGames, kpis, config } = summary;
  const registeredCount = officialGames.filter((g) => g.status === 'registered').length;
  const hasOfficialDraw = config.drawnNumbers.length > 0;
  const activeDrawSet = useMemo(() => new Set(config.drawnNumbers), [config.drawnNumbers]);

  return (
    <div className="space-y-5">
      <section className="bg-white rounded-2xl border border-slate-200/80 p-5 sm:p-7">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-slate-100">
          <div>
            <p className="text-xs font-medium text-emerald-700">Bilhetes lançados no bolão</p>
            <h2 className="font-display text-xl sm:text-2xl font-bold text-slate-900 mt-0.5">
              Jogos Realizados
            </h2>
            <p className="text-sm text-slate-600 mt-1">
              Cada jogo abaixo exibe as dezenas lançadas para a {config.title}.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-4 sm:gap-6 shrink-0">
            {hasOfficialDraw && (
              <label className="inline-flex items-center gap-2 px-3 py-2 rounded-xl border border-emerald-200 bg-emerald-50/70 text-xs font-semibold text-emerald-900 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={highlightDrawn}
                  onChange={(e) => setHighlightDrawn(e.target.checked)}
                  className="accent-[#00875A] w-4 h-4 cursor-pointer"
                />
                <span>Marcar números sorteados</span>
              </label>
            )}
            <div>
              <p className="text-xs text-slate-500">Total lançado</p>
              <p className="font-mono text-xl font-bold text-slate-900 tabular-nums">
                {officialGames.length} {officialGames.length === 1 ? 'jogo' : 'jogos'}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Oficiais na Caixa</p>
              <p className="font-mono text-xl font-bold text-emerald-700 tabular-nums">
                {registeredCount}
              </p>
            </div>
          </div>
        </div>

        {officialGames.length === 0 ? (
          <div className="py-10 px-4 mt-5 rounded-xl bg-slate-50 border border-slate-200/70 text-center space-y-2">
            <Ticket className="w-6 h-6 text-slate-400 mx-auto" />
            <p className="text-sm font-semibold text-slate-800">
              Nenhum jogo lançado ainda
            </p>
            <p className="text-xs text-slate-500 max-w-md mx-auto leading-relaxed">
              Com o valor atual arrecadado, já temos capacidade para {kpis.estimatedGamesCount}{' '}
              {kpis.estimatedGamesCount === 1 ? 'jogo' : 'jogos'} de {config.betStrategySize} dezenas. Assim que o organizador registrar os bilhetes, eles aparecerão listados um abaixo do outro aqui.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100 mt-2">
            {officialGames.map((game, idx) => {
              const gameNumber = String(officialGames.length - idx).padStart(2, '0');
              const matchedCount = hasOfficialDraw
                ? game.numbers.filter((n) => activeDrawSet.has(n)).length
                : 0;
              const prize = getPrizeLabel(matchedCount);
              return (
                <article key={game.id} className="py-5 first:pt-4 last:pb-1 space-y-3">
                  {/* Game Header */}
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
                            ? 'text-emerald-700 font-semibold'
                            : 'text-amber-700 font-semibold'
                        }
                      >
                        {game.status === 'registered' ? 'Registrado na Caixa' : 'Desdobramento gerado'}
                      </span>
                      {game.ticketCode && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono text-slate-600">Bilhete {game.ticketCode}</span>
                        </>
                      )}
                    </div>

                    <div className="flex items-center gap-3">
                      {hasOfficialDraw && highlightDrawn && (
                        <span
                          className={`font-mono text-xs font-bold tabular-nums flex items-center gap-1 ${
                            matchedCount > 0 ? 'text-[#00875A]' : 'text-slate-400'
                          }`}
                        >
                          {matchedCount > 0 && <CheckCircle2 className="w-3.5 h-3.5" />}
                          <span>
                            {matchedCount} {matchedCount === 1 ? 'marcado' : 'marcados'}
                            {prize ? ` · ${prize}` : ''}
                          </span>
                        </span>
                      )}
                      <span className="text-[11px] font-mono text-slate-400 tabular-nums">
                        {formatDateTimeBR(game.createdAt)}
                      </span>
                    </div>
                  </div>

                  {/* Numbers launched right below the game title */}
                  <div className="flex flex-wrap items-center gap-2">
                    {game.numbers.map((num) => {
                      const isHit = hasOfficialDraw && highlightDrawn && activeDrawSet.has(num);
                      return (
                        <span
                          key={num}
                          className={`w-10 h-10 sm:w-11 sm:h-11 rounded-full font-mono text-sm font-bold tabular-nums flex items-center justify-center transition-colors ${
                            isHit
                              ? 'bg-[#00875A] text-white ring-2 ring-emerald-200 shadow-sm'
                              : 'bg-slate-100 border border-slate-200 text-slate-900'
                          }`}
                        >
                          {padDezena(num)}
                        </span>
                      );
                    })}
                  </div>

                  {game.receiptImageData && (
                    <div>
                      <button
                        type="button"
                        onClick={() =>
                          setPreviewReceipt({
                            image: game.receiptImageData!,
                            code: game.ticketCode,
                            numbers: game.numbers,
                            label: `Jogo ${gameNumber}`,
                          })
                        }
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 hover:text-emerald-800 underline-offset-4 hover:underline min-h-[36px] cursor-pointer"
                      >
                        <FileCheck2 className="w-4 h-4" />
                        <span>Ver comprovante oficial da lotérica</span>
                      </button>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>

      {previewReceipt && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white rounded-2xl max-w-lg w-full p-5 space-y-4">
            <div className="flex items-center justify-between gap-4">
              <div>
                <h4 className="font-display text-lg font-bold text-slate-900">
                  Comprovante — {previewReceipt.label}
                </h4>
                {previewReceipt.code && (
                  <p className="font-mono text-xs text-slate-500">Bilhete: {previewReceipt.code}</p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setPreviewReceipt(null)}
                aria-label="Fechar comprovante"
                className="w-11 h-11 rounded-xl hover:bg-slate-100 flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5 text-slate-700" />
              </button>
            </div>

            <div className="rounded-xl overflow-hidden border border-slate-200 bg-slate-50 max-h-[60vh] flex items-center justify-center">
              <img
                src={previewReceipt.image}
                alt="Foto do bilhete oficial da Caixa"
                referrerPolicy="no-referrer"
                className="max-h-[58vh] w-auto object-contain"
              />
            </div>

            <div className="flex flex-wrap gap-1.5 justify-center">
              {previewReceipt.numbers.map((n) => (
                <span
                  key={n}
                  className="px-2.5 py-1 rounded-full bg-slate-100 text-slate-900 font-mono text-xs font-semibold tabular-nums"
                >
                  {padDezena(n)}
                </span>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
