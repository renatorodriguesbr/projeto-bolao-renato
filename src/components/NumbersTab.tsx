import { AlertCircle, CheckCircle2, Dices, Lock, Pencil, QrCode, RotateCcw, X } from 'lucide-react';
import { useState } from 'react';
import { formatDateTimeBR, padDezena } from '../lib/format';
import type { NumberRanking, ParticipantPrivate, PoolConfig } from '../types/bolao';
import { NumberRankingList } from './NumberRankingList';

interface NumbersTabProps {
  participant: ParticipantPrivate;
  config: PoolConfig;
  isPastDeadline: boolean;
  token: string;
  onParticipantUpdated: (updated: ParticipantPrivate) => void;
  onGoToPayment: () => void;
  /** Ranking published by the admin; the server only sends it to paid participants */
  numberRanking?: NumberRanking | null;
}

const MAX_NUMBERS = 8;

export function NumbersTab({
  participant,
  config,
  isPastDeadline,
  token,
  onParticipantUpdated,
  onGoToPayment,
  numberRanking,
}: NumbersTabProps) {
  const [selected, setSelected] = useState<number[]>([]);
  const [limitWarning, setLimitWarning] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Changing numbers already sent: allowed for paid participants until the pool deadline
  const [editing, setEditing] = useState(false);
  const canEdit = participant.numbersStatus === 'submitted' && participant.paymentStatus === 'paid' && !isPastDeadline;
  const editCount = participant.numbersEditCount ?? 0;

  function startEditing() {
    setSelected([...participant.numbers]);
    setError(null);
    setLimitWarning(false);
    setEditing(true);
  }

  function cancelEditing() {
    setEditing(false);
    setSelected([]);
    setError(null);
    setLimitWarning(false);
  }

  function toggleNumber(n: number) {
    if (isPastDeadline || (participant.numbersStatus === 'submitted' && !editing)) return;
    setError(null);

    if (selected.includes(n)) {
      setSelected((prev) => prev.filter((item) => item !== n));
      setLimitWarning(false);
      return;
    }

    if (selected.length >= MAX_NUMBERS) {
      setLimitWarning(true);
      return;
    }

    setLimitWarning(false);
    setSelected((prev) => [...prev, n].sort((a, b) => a - b));
  }

  function handleSurpresinha() {
    if (isPastDeadline) return;
    setError(null);
    setLimitWarning(false);
    const pool = Array.from({ length: 60 }, (_, idx) => idx + 1).filter((n) => !selected.includes(n));
    const needed = MAX_NUMBERS - selected.length;
    const picks = [...selected];
    for (let i = 0; i < needed && pool.length > 0; i += 1) {
      const randIndex = Math.floor(Math.random() * pool.length);
      picks.push(pool[randIndex]);
      pool.splice(randIndex, 1);
    }
    setSelected(picks.sort((a, b) => a - b));
  }

  function handleClear() {
    setSelected([]);
    setLimitWarning(false);
    setError(null);
  }

  async function handleConfirmNumbers() {
    if (selected.length === 0) {
      setError('Escolha pelo menos 1 dezena (recomendado 8) antes de confirmar.');
      return;
    }

    setError(null);
    setSubmitting(true);
    try {
      const response = await fetch('/api/me/numbers', {
        method: editing ? 'PUT' : 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ numbers: selected }),
      });
      const data = (await response.json()) as { participant?: ParticipantPrivate; error?: string };
      if (!response.ok || !data.participant) {
        setError(data.error || 'Não foi possível salvar suas dezenas.');
        return;
      }
      onParticipantUpdated(data.participant);
      setEditing(false);
      setSelected([]);
    } catch {
      setError('Erro de conexão ao registrar suas dezenas.');
    } finally {
      setSubmitting(false);
    }
  }

  if (participant.numbersStatus === 'submitted' && !(editing && canEdit)) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200/80 p-5 sm:p-7 space-y-6">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="w-11 h-11 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-center shrink-0">
              <Lock className="w-5 h-5 text-[#00875A]" />
            </div>
            <div>
              <p className="text-xs font-medium text-emerald-700">Palpites travados no sistema</p>
              <h2 className="font-display text-xl sm:text-2xl font-bold text-slate-900 mt-0.5">
                Números Enviados
              </h2>
              <p className="text-sm text-slate-600 mt-1">
                {editCount > 0 ? 'Última alteração em' : 'Registrados em'} {formatDateTimeBR(participant.numbersSubmittedAt)}.{' '}
                {canEdit
                  ? `Você pode alterar até ${formatDateTimeBR(config.deadlineIso)}.`
                  : 'O prazo terminou e o volante está bloqueado para garantir lisura no fechamento.'}
              </p>
              <p className="text-xs text-slate-500 mt-1">
                {editCount === 0
                  ? 'Você ainda não alterou seus números.'
                  : `Você alterou seus números ${editCount} ${editCount === 1 ? 'vez' : 'vezes'}.`}
              </p>
            </div>
          </div>
          {canEdit && (
            <button
              type="button"
              onClick={startEditing}
              className="h-11 px-4 rounded-xl border border-emerald-300 bg-white hover:bg-emerald-50 text-emerald-800 text-sm font-semibold flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Pencil className="w-4 h-4" />
              <span>Alterar meus números</span>
            </button>
          )}
        </div>

        <div className="py-4 px-3 rounded-2xl bg-slate-50 border border-slate-200/70">
          <p className="text-xs font-medium text-slate-500 mb-3 text-center">
            Suas {participant.numbers.length} dezenas da sorte
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2.5 sm:gap-3">
            {participant.numbers.map((num) => (
              <div
                key={num}
                className="w-12 h-12 sm:w-14 sm:h-14 rounded-full bg-gradient-to-br from-[#059669] to-[#006B47] text-white font-mono text-lg sm:text-xl font-bold tabular-nums flex items-center justify-center shadow-sm"
              >
                {padDezena(num)}
              </div>
            ))}
          </div>
        </div>

        {participant.paymentStatus === 'paid' ? (
          <div className="flex items-center gap-2.5 text-sm text-emerald-800 font-medium">
            <CheckCircle2 className="w-5 h-5 text-[#00875A] shrink-0" />
            <span>
              Pix confirmado: suas dezenas estão validadas e já contam para os jogos oficiais do bolão.
            </span>
          </div>
        ) : null}

        {participant.paymentStatus === 'paid' && numberRanking && (
          <NumberRankingList ranking={numberRanking} highlight={participant.numbers} />
        )}

        {participant.paymentStatus === 'paid' ? null : (
          <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-2.5">
              <AlertCircle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
              <p className="text-sm text-amber-900">
                <strong>Atenção:</strong> Seus números já foram reservados, mas só entrarão nos jogos oficiais após a confirmação do Pix até {formatDateTimeBR(config.deadlineIso)}.
              </p>
            </div>
            <button
              type="button"
              onClick={onGoToPayment}
              className="h-11 px-4 rounded-xl bg-amber-800 hover:bg-amber-900 text-white text-sm font-semibold whitespace-nowrap shrink-0 cursor-pointer"
            >
              Pagar via Pix
            </button>
          </div>
        )}
      </div>
    );
  }

  if (participant.paymentStatus !== 'paid') {
    return (
      <div className="bg-white rounded-2xl border border-slate-200/80 p-5 sm:p-7 space-y-5">
        <div className="flex items-start gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-center shrink-0">
            <Lock className="w-5 h-5 text-amber-700" />
          </div>
          <div>
            <p className="text-xs font-medium text-amber-700">Liberação após confirmação do Pix</p>
            <h2 className="font-display text-xl sm:text-2xl font-bold text-slate-900 mt-0.5">
              Pague o Pix para Escolher seus Números
            </h2>
            <p className="text-sm text-slate-600 mt-1 leading-relaxed">
              O volante digital e o envio das 8 dezenas da sorte são liberados automaticamente assim que o pagamento da sua participação via Pix for confirmado.
            </p>
          </div>
        </div>

        <div className="pt-2 flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-t border-slate-100">
          <p className="text-xs text-slate-500">
            Prazo limite da edição: {formatDateTimeBR(config.deadlineIso)}
          </p>
          <button
            type="button"
            onClick={onGoToPayment}
            className="h-11 px-5 rounded-xl bg-[#00875A] hover:bg-[#00734C] text-white text-sm font-semibold flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <QrCode className="w-4 h-4" />
            <span>Ir para Pagamento Pix</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-white rounded-2xl border border-slate-200/80 p-5 sm:p-7 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
        <div>
          <h2 className="font-display text-xl sm:text-2xl font-bold text-slate-900">
            {editing ? 'Alterar Meus Números' : 'Volante Digital'}
          </h2>
          <p className="text-sm text-slate-600 mt-0.5">
            {editing
              ? `Ajuste suas dezenas e confirme. Você pode alterar até ${formatDateTimeBR(config.deadlineIso)}.`
              : 'Escolha até 8 dezenas de 01 a 60 para compor os jogos coletivos.'}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span className="font-mono text-sm font-semibold text-slate-900 tabular-nums">
            Selecionados: {selected.length} de {MAX_NUMBERS} números
          </span>
        </div>
      </div>

      {limitWarning && (
        <div
          role="status"
          className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs sm:text-sm text-amber-900 flex items-center gap-2"
        >
          <AlertCircle className="w-4 h-4 text-amber-700 shrink-0" />
          <span>Limite de 8 dezenas atingido. Toque em um número selecionado para desmarcar.</span>
        </div>
      )}

      {error && (
        <div role="alert" className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800">
          {error}
        </div>
      )}

      {/* Selected preview strip */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex flex-wrap items-center gap-2 min-h-[40px]">
          {selected.length === 0 ? (
            <span className="text-xs text-slate-500">Nenhuma dezena marcada ainda</span>
          ) : (
            selected.map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => toggleNumber(n)}
                aria-label={`Remover dezena ${padDezena(n)}`}
                className="w-9 h-9 rounded-full bg-[#00875A] text-white font-mono text-sm font-semibold tabular-nums flex items-center justify-center cursor-pointer hover:bg-[#00734C]"
              >
                {padDezena(n)}
              </button>
            ))
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleSurpresinha}
            disabled={isPastDeadline || selected.length >= MAX_NUMBERS}
            className="h-11 px-3.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <Dices className="w-4 h-4" />
            <span>Surpresinha</span>
          </button>

          {selected.length > 0 && (
            <button
              type="button"
              onClick={handleClear}
              className="h-11 px-3.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium flex items-center gap-1.5 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Limpar</span>
            </button>
          )}
        </div>
      </div>

      {/* 01-60 Touch Lottery Grid (>= 44px touch targets) */}
      <div className="grid grid-cols-6 sm:grid-cols-10 gap-2">
        {Array.from({ length: 60 }, (_, index) => {
          const num = index + 1;
          const isSelected = selected.includes(num);
          return (
            <button
              key={num}
              type="button"
              disabled={isPastDeadline}
              onClick={() => toggleNumber(num)}
              aria-pressed={isSelected}
              className={`min-h-[44px] rounded-xl font-mono text-sm font-semibold tabular-nums transition-transform active:scale-95 flex items-center justify-center cursor-pointer disabled:opacity-50 ${
                isSelected
                  ? 'bg-[#00875A] text-white shadow-sm ring-2 ring-emerald-200'
                  : 'bg-slate-50 hover:bg-slate-100 text-slate-800 border border-slate-200/80'
              }`}
            >
              {padDezena(num)}
            </button>
          );
        })}
      </div>

      <div className="pt-3 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <p className="text-xs text-slate-500">
          {editing
            ? 'A alteração substitui seus números atuais e fica registrada no contador de alterações.'
            : `Depois de confirmar, você ainda pode alterar suas dezenas até ${formatDateTimeBR(config.deadlineIso)}.`}
        </p>
        <div className="flex flex-col sm:flex-row gap-2 shrink-0">
        {editing && (
          <button
            type="button"
            onClick={cancelEditing}
            disabled={submitting}
            className="h-12 px-5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 font-medium text-sm flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer disabled:opacity-50"
          >
            <X className="w-4 h-4" />
            <span>Cancelar</span>
          </button>
        )}
        <button
          type="button"
          onClick={handleConfirmNumbers}
          disabled={submitting || selected.length === 0 || isPastDeadline}
          className="h-12 px-6 rounded-xl bg-[#00875A] hover:bg-[#00734C] text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
        >
          <Lock className="w-4 h-4" />
          <span>
            {submitting
              ? 'Salvando dezenas...'
              : editing
                ? `Salvar Alteração (${selected.length})`
                : `Confirmar Meus Números (${selected.length})`}
          </span>
        </button>
        </div>
      </div>
    </div>
  );
}
