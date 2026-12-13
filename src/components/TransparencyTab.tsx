import { CheckCircle2, Clock, FileCheck2, Search, Ticket, Users, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { formatBRL, formatDateTimeBR, padDezena } from '../lib/format';
import type { PoolSummaryResponse } from '../types/bolao';

interface TransparencyTabProps {
  summary: PoolSummaryResponse;
}

type ParticipantFilter = 'all' | 'paid' | 'pending';

export function TransparencyTab({ summary }: TransparencyTabProps) {
  const [filter, setFilter] = useState<ParticipantFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [previewReceipt, setPreviewReceipt] = useState<{
    image: string;
    code: string | null;
    numbers: number[];
  } | null>(null);

  const { config, kpis, participants, numberFrequencies, officialGames } = summary;
  const progressPct = Math.min(100, Math.round((kpis.paidCount / Math.max(1, kpis.totalParticipants)) * 100));

  const filteredParticipants = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return participants.filter((p) => {
      if (filter === 'paid' && p.paymentStatus !== 'paid') return false;
      if (filter === 'pending' && p.paymentStatus !== 'pending') return false;
      if (q && !p.displayName.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [participants, filter, searchQuery]);

  const topNumbers = numberFrequencies.slice(0, 12);

  return (
    <div className="space-y-6">
      {/* Pool Thermometer KPI Strip */}
      <section className="bg-white rounded-2xl border border-slate-200/80 p-5 sm:p-7 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
          <div>
            <p className="text-xs font-medium text-emerald-700">Auditoria em tempo real</p>
            <h2 className="font-display text-xl sm:text-2xl font-bold text-slate-900 mt-0.5">
              Termômetro do Bolão
            </h2>
          </div>
          <p className="text-xs text-slate-500 tabular-nums">
            Pix confirmados: {kpis.paidCount} de {kpis.totalParticipants} participantes ({progressPct}%)
          </p>
        </div>

        <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
          <div
            className="h-full bg-[#00875A] transition-all duration-300"
            style={{ width: `${progressPct}%` }}
          />
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 pt-2">
          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/70">
            <p className="text-xs text-slate-500">Participantes Pagos</p>
            <p className="font-mono text-2xl font-bold text-emerald-700 tabular-nums mt-1">
              {kpis.paidCount}
              <span className="text-sm font-normal text-slate-500"> / {kpis.totalParticipants}</span>
            </p>
          </div>

          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/70">
            <p className="text-xs text-slate-500">Total Arrecadado</p>
            <p className="font-mono text-2xl font-bold text-slate-900 tabular-nums mt-1">
              {formatBRL(kpis.totalCollected)}
            </p>
          </div>

          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/70">
            <p className="text-xs text-slate-500">Capacidade ({config.betStrategySize} dez.)</p>
            <p className="font-mono text-2xl font-bold text-slate-900 tabular-nums mt-1">
              {kpis.estimatedGamesCount} {kpis.estimatedGamesCount === 1 ? 'jogo' : 'jogos'}
            </p>
            <p className="text-[11px] text-slate-500 tabular-nums mt-0.5">
              {formatBRL(kpis.unitBetCost)}/volante · sobra {formatBRL(kpis.remainingBalanceForNextGame)}
            </p>
          </div>

          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/70">
            <p className="text-xs text-slate-500">Bilhetes Registrados</p>
            <p className="font-mono text-2xl font-bold text-slate-900 tabular-nums mt-1">
              {kpis.officialGamesCount}
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5">
              {kpis.officialGamesCount > 0 ? 'Comprovados na Caixa' : 'Aguardando fechamento'}
            </p>
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left/Top: Official Tickets & Desdobramento Audit */}
        <section className="lg:col-span-7 space-y-6">
          <div className="bg-white rounded-2xl border border-slate-200/80 p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-lg font-bold text-slate-900">
                  Auditoria dos Bilhetes Oficiais
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Dezenas fechadas e fotos dos recibos da lotérica para conferência no dia 31/12.
                </p>
              </div>
              <Ticket className="w-5 h-5 text-slate-400 shrink-0" />
            </div>

            {officialGames.length === 0 ? (
              <div className="py-8 px-4 rounded-xl bg-slate-50 border border-slate-200/70 text-center space-y-1.5">
                <p className="text-sm font-medium text-slate-800">
                  Aguardando fechamento dos pagamentos para registro na lotérica
                </p>
                <p className="text-xs text-slate-500 max-w-md mx-auto">
                  Assim que o prazo limite encerrar ou os pagamentos forem fechados, o organizador publicará aqui os jogos gerados e as fotos dos bilhetes da Caixa.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {officialGames.map((game, idx) => (
                  <div key={game.id} className="py-4 first:pt-1 last:pb-1 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-slate-900">
                          Jogo #{officialGames.length - idx}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{game.dezenasCount} dezenas</span>
                        <span aria-hidden="true">·</span>
                        <span className={game.status === 'registered' ? 'text-emerald-700 font-medium' : 'text-amber-700 font-medium'}>
                          {game.status === 'registered' ? 'Registrado na Caixa' : 'Rascunho de desdobramento'}
                        </span>
                      </div>
                      {game.ticketCode && (
                        <span className="font-mono text-slate-600">Bilhete {game.ticketCode}</span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {game.numbers.map((n) => (
                        <span
                          key={n}
                          className="w-9 h-9 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-900 font-mono text-xs font-bold tabular-nums flex items-center justify-center"
                        >
                          {padDezena(n)}
                        </span>
                      ))}
                    </div>

                    {game.receiptImageData && (
                      <button
                        type="button"
                        onClick={() =>
                          setPreviewReceipt({
                            image: game.receiptImageData!,
                            code: game.ticketCode,
                            numbers: game.numbers,
                          })
                        }
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 hover:text-emerald-800 underline-offset-4 hover:underline min-h-[36px] cursor-pointer"
                      >
                        <FileCheck2 className="w-4 h-4" />
                        <span>Ver foto do comprovante oficial</span>
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Most voted numbers ranking */}
          <div className="bg-white rounded-2xl border border-slate-200/80 p-5 sm:p-6 space-y-4">
            <div>
              <h3 className="font-display text-lg font-bold text-slate-900">
                Dezenas Mais Escolhidas (Desdobramento)
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Apenas palpites de participantes com Pix confirmado entram no algoritmo de fechamento.
              </p>
            </div>

            {topNumbers.length === 0 ? (
              <p className="text-sm text-slate-500 py-3">
                Ainda não há dezenas enviadas pelos participantes.
              </p>
            ) : (
              <div className="grid grid-cols-3 sm:grid-cols-4 gap-2.5">
                {topNumbers.map((item) => (
                  <div
                    key={item.number}
                    className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50 border border-slate-200/70"
                  >
                    <span className="w-8 h-8 rounded-full bg-slate-900 text-white font-mono text-xs font-bold tabular-nums flex items-center justify-center">
                      {padDezena(item.number)}
                    </span>
                    <div className="text-right">
                      <p className="font-mono text-xs font-semibold text-emerald-700 tabular-nums">
                        {item.paidVotes} {item.paidVotes === 1 ? 'voto' : 'votos'}
                      </p>
                      <p className="text-[10px] text-slate-500 tabular-nums">
                        {item.totalVotes} total
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* Right: Privacy-safe Participant List */}
        <section className="lg:col-span-5 bg-white rounded-2xl border border-slate-200/80 p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-lg font-bold text-slate-900">
                Lista de Participantes
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Nomes abreviados para transparência e privacidade.
              </p>
            </div>
            <Users className="w-5 h-5 text-slate-400 shrink-0" />
          </div>

          {/* Interactive Filter Controls */}
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl">
            <button
              type="button"
              onClick={() => setFilter('all')}
              className={`flex-1 py-2 px-3 text-xs font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                filter === 'all' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Todos ({participants.length})
            </button>
            <button
              type="button"
              onClick={() => setFilter('paid')}
              className={`flex-1 py-2 px-3 text-xs font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                filter === 'paid' ? 'bg-white text-emerald-800 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Pagos ({kpis.paidCount})
            </button>
            <button
              type="button"
              onClick={() => setFilter('pending')}
              className={`flex-1 py-2 px-3 text-xs font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                filter === 'pending' ? 'bg-white text-amber-800 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Pendentes ({kpis.totalParticipants - kpis.paidCount})
            </button>
          </div>

          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              placeholder="Buscar participante..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full h-11 pl-10 pr-4 rounded-xl border border-slate-200 bg-slate-50 text-sm text-slate-900 focus:outline-none focus:bg-white focus:ring-2 focus:ring-emerald-600"
            />
          </div>

          {filteredParticipants.length === 0 ? (
            <p className="text-sm text-slate-500 py-6 text-center">
              Nenhum participante encontrado neste filtro.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 max-h-[440px] overflow-y-auto pr-1">
              {filteredParticipants.map((p) => {
                const isPaid = p.paymentStatus === 'paid';
                return (
                  <div
                    key={p.id}
                    className="py-3.5 flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${
                          isPaid ? 'bg-emerald-50 text-[#00875A]' : 'bg-amber-50 text-amber-700'
                        }`}
                      >
                        {isPaid ? <CheckCircle2 className="w-4 h-4" /> : <Clock className="w-4 h-4" />}
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-900 truncate">
                          {p.displayName}
                        </p>
                        <div className="flex items-center gap-1.5 text-xs text-slate-500 truncate">
                          <span className={isPaid ? 'text-emerald-700 font-medium' : 'text-amber-700 font-medium'}>
                            {isPaid ? 'Pago' : 'Pendente'}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>
                            {p.numbersStatus === 'submitted' ? 'Números enviados' : 'Sem palpites'}
                          </span>
                        </div>
                      </div>
                    </div>

                    {p.paidAt && (
                      <span className="text-[11px] font-mono text-slate-400 tabular-nums shrink-0">
                        {formatDateTimeBR(p.paidAt)}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Receipt Lightbox Modal */}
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
                  Comprovante Oficial da Lotérica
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
                  className="px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-900 font-mono text-xs font-semibold tabular-nums"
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
