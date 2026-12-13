import { Check, CheckCircle2, Copy, FlaskConical, QrCode, RefreshCw, ShieldCheck } from 'lucide-react';
import { useEffect, useState } from 'react';
import { formatBRL, formatDateTimeBR } from '../lib/format';
import type { ParticipantPrivate, PaymentRoster, PoolConfig } from '../types/bolao';
import { PaymentRosterList } from './PaymentRosterList';

interface PaymentTabProps {
  participant: ParticipantPrivate;
  config: PoolConfig;
  isPastDeadline: boolean;
  token: string;
  onParticipantUpdated: (updated: ParticipantPrivate) => void;
  onGoToNumbers: () => void;
  /** Read-only payment list of this pool (null when the pool hides it) */
  paymentRoster: PaymentRoster | null;
}

export function PaymentTab({
  participant,
  config,
  isPastDeadline,
  token,
  onParticipantUpdated,
  onGoToNumbers,
  paymentRoster,
}: PaymentTabProps) {
  const [loadingPix, setLoadingPix] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [simulatingPaid, setSimulatingPaid] = useState(false);
  const [simulatedPayerName, setSimulatedPayerName] = useState(participant.fullName);
  const [copied, setCopied] = useState(false);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setSimulatedPayerName(participant.fullName);
  }, [participant.fullName]);

  async function handleGeneratePix() {
    setError(null);
    setStatusNote(null);
    setLoadingPix(true);
    try {
      const response = await fetch('/api/me/pix', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
      });
      const data = (await response.json()) as { participant?: ParticipantPrivate; error?: string };
      if (!response.ok || !data.participant) {
        setError(data.error || 'Erro ao gerar cobrança Pix.');
        return;
      }
      onParticipantUpdated(data.participant);
    } catch {
      setError('Falha de rede ao gerar o Pix.');
    } finally {
      setLoadingPix(false);
    }
  }

  async function handleCheckStatus() {
    setError(null);
    setStatusNote(null);
    setRefreshing(true);
    try {
      const response = await fetch('/api/me/pix/check', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
      });
      const data = (await response.json()) as {
        participant?: ParticipantPrivate;
        verified?: boolean;
        error?: string;
      };
      if (!response.ok) {
        setError(data.error || 'Não foi possível consultar o status agora.');
        return;
      }
      if (data.participant) {
        onParticipantUpdated(data.participant);
      }
      if (!data.verified) {
        setStatusNote(
          config.mercadoPagoConfigured
            ? 'Pagamento ainda não compensado no Mercado Pago. Se acabou de pagar, aguarde alguns segundos e tente novamente.'
            : 'Pagamento ainda pendente. Use o simulador abaixo para testar o retorno automático antes de inserir as chaves.'
        );
      }
    } catch {
      setError('Não foi possível consultar o status agora.');
    } finally {
      setRefreshing(false);
    }
  }

  async function handleSimulatePaid() {
    setError(null);
    setStatusNote(null);
    setSimulatingPaid(true);
    try {
      const response = await fetch('/api/me/pix/simulate-paid', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ payerName: simulatedPayerName }),
      });
      const data = (await response.json()) as { participant?: ParticipantPrivate; error?: string };
      if (!response.ok || !data.participant) {
        setError(data.error || 'Não foi possível simular a confirmação do Pix.');
        return;
      }
      onParticipantUpdated(data.participant);
    } catch {
      setError('Falha de rede ao simular o pagamento.');
    } finally {
      setSimulatingPaid(false);
    }
  }

  async function handleCopyPix() {
    if (!participant.pixQrCode) return;
    try {
      await navigator.clipboard.writeText(participant.pixQrCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      setError('Não foi possível copiar automaticamente. Selecione o código manualmente.');
    }
  }

  if (participant.paymentStatus === 'paid') {
    return (
      <div className="bg-white rounded-2xl border border-slate-200/80 p-5 sm:p-7 space-y-6">
        <div className="flex items-start gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-center shrink-0">
            <CheckCircle2 className="w-6 h-6 text-[#00875A]" />
          </div>
          <div>
            <p className="text-xs font-medium text-emerald-700">Pagamento confirmado</p>
            <h2 className="font-display text-xl sm:text-2xl font-bold text-slate-900 mt-0.5">
              Pagamento Confirmado
            </h2>
            <p className="text-sm text-slate-600 mt-1">
              Sua participação no {config.title} está garantida e contabilizada no saldo oficial.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-4 border-t border-slate-100">
          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/70">
            <p className="text-xs text-slate-500">Valor liquidado</p>
            <p className="font-mono text-lg font-semibold text-slate-900 tabular-nums mt-0.5">
              {formatBRL(config.participationAmount)}
            </p>
          </div>

          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/70">
            <p className="text-xs text-slate-500">Data e hora da compensação</p>
            <p className="font-mono text-base font-semibold text-slate-900 tabular-nums mt-0.5">
              {formatDateTimeBR(participant.paidAt)}
            </p>
          </div>

          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/70">
            <p className="text-xs text-slate-500">ID da transação (Mercado Pago)</p>
            <p className="font-mono text-sm font-medium text-slate-900 break-all mt-0.5">
              {participant.mpPaymentId || 'Confirmado'}
            </p>
          </div>

          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/70">
            <p className="text-xs text-slate-500">Titularidade Pix recebida</p>
            <p className="text-sm font-medium text-slate-900 mt-0.5">
              {participant.mpPayerName || participant.fullName}
              <span className="text-xs text-emerald-700 ml-1.5">
                {participant.payerNameMatch ? '· Conferido' : '· Validado via ID'}
              </span>
            </p>
          </div>
        </div>

        {participant.numbersStatus === 'not_submitted' && (
          <div className="pt-2 flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-t border-slate-100">
            <p className="text-sm text-slate-700">
              Falta apenas escolher suas 8 dezenas da sorte para o fechamento coletivo.
            </p>
            <button
              type="button"
              onClick={onGoToNumbers}
              className="h-11 px-5 rounded-xl bg-[#00875A] hover:bg-[#00734C] text-white text-sm font-semibold whitespace-nowrap shrink-0 cursor-pointer"
            >
              Escolher Meus Números
            </button>
          </div>
        )}

        {paymentRoster && <PaymentRosterList roster={paymentRoster} />}
      </div>
    );
  }

  return (
    <div className="bg-white rounded-2xl border border-slate-200/80 p-5 sm:p-7 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-slate-100">
        <div>
          <p className="text-xs font-medium text-amber-700">Aguardando pagamento via Pix</p>
          <h2 className="font-display text-xl sm:text-2xl font-bold text-slate-900 mt-0.5">
            Pagar Participação no Bolão
          </h2>
          <p className="text-sm text-slate-600 mt-1">
            Cobrança exclusiva via Pix vinculada ao seu celular para identificar quem pagou automaticamente.
          </p>
        </div>

        <div className="sm:text-right shrink-0">
          <p className="text-xs text-slate-500">Valor da participação</p>
          <p className="font-mono text-2xl sm:text-3xl font-bold text-slate-900 tabular-nums">
            {formatBRL(config.participationAmount)}
          </p>
        </div>
      </div>

      {error && (
        <div role="alert" className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800">
          {error}
        </div>
      )}

      {statusNote && (
        <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-sm text-slate-700">
          {statusNote}
        </div>
      )}

      {!participant.pixQrCode ? (
        <div className="py-4 space-y-4">
          {isPastDeadline ? (
            <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-sm text-amber-900">
              O prazo limite de pagamento ({formatDateTimeBR(config.deadlineIso)}) foi encerrado. Entre em contato com o organizador.
            </div>
          ) : (
            <>
              <div className="flex items-start gap-3 text-sm text-slate-600">
                <ShieldCheck className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
                <p>
                  Ao gerar o Pix direto nesta tela, o pagamento cai na conta do bolão sem taxas de cartão e sem sair do aplicativo — com confirmação automática assim que o banco compensar.
                </p>
              </div>
              <button
                type="button"
                onClick={handleGeneratePix}
                disabled={loadingPix}
                className="w-full sm:w-auto min-w-[240px] h-12 px-6 rounded-xl bg-[#00875A] hover:bg-[#00734C] text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60"
              >
                <QrCode className="w-4 h-4" />
                <span>{loadingPix ? 'Gerando Pix...' : 'Gerar Pix Copia e Cola'}</span>
              </button>
            </>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-start">
          <div className="md:col-span-5 flex flex-col items-center p-4 rounded-2xl bg-slate-50 border border-slate-200/80">
            {participant.pixQrCodeBase64 ? (
              <img
                src={`data:image/png;base64,${participant.pixQrCodeBase64}`}
                alt="QR Code Pix para pagamento da participação"
                className="w-52 h-52 rounded-xl bg-white p-2 border border-slate-200 object-contain"
              />
            ) : (
              <div className="w-52 h-52 rounded-xl bg-white border border-slate-200 flex items-center justify-center text-xs text-slate-500">
                QR Code disponível via Copia e Cola
              </div>
            )}
            <p className="text-xs text-slate-500 mt-3 text-center tabular-nums">
              Expira em {formatDateTimeBR(participant.pixExpiresAt)}
            </p>
          </div>

          <div className="md:col-span-7 space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1.5">
                Pix Copia e Cola
              </label>
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 font-mono text-xs text-slate-700 break-all max-h-24 overflow-y-auto select-all">
                {participant.pixQrCode}
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-3">
              <button
                type="button"
                onClick={handleCopyPix}
                className="flex-1 h-12 px-5 rounded-xl bg-[#00875A] hover:bg-[#00734C] text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                <span>{copied ? 'Código Pix Copiado!' : 'Copiar Código Pix'}</span>
              </button>

              <button
                type="button"
                onClick={handleCheckStatus}
                disabled={refreshing}
                className="h-12 px-4 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 font-medium text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60"
              >
                <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
                <span>Atualizar status</span>
              </button>
            </div>

            <p className="text-sm text-slate-600 leading-relaxed">
              Assim que você pagar no app do seu banco, esta tela será atualizada automaticamente em alguns segundos.
            </p>

            {participant.pixMode === 'sandbox' && !config.mercadoPagoConfigured && (
              <div className="p-4 rounded-xl bg-amber-50/90 border border-amber-200 space-y-3">
                <div className="flex items-start gap-2.5">
                  <FlaskConical className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <p className="text-xs font-semibold text-amber-950">
                      Simulação Completa (Pré-Credenciais Mercado Pago)
                    </p>
                    <p className="text-xs text-amber-900 leading-relaxed">
                      Teste o retorno automático e a conferência de titularidade antes de inserir <code className="font-mono">MERCADO_PAGO_ACCESS_TOKEN</code> nos Secrets.
                    </p>
                  </div>
                </div>

                <div className="space-y-2 pt-1">
                  <label htmlFor="sandbox-payer-name" className="block text-xs font-medium text-amber-950">
                    Nome do pagador retornado pelo banco (simulado)
                  </label>
                  <input
                    id="sandbox-payer-name"
                    type="text"
                    value={simulatedPayerName}
                    onChange={(e) => setSimulatedPayerName(e.target.value)}
                    placeholder="Ex: Maria Silva ou Pagador Terceiro"
                    className="w-full h-11 px-3.5 rounded-xl border border-amber-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-600"
                  />
                  <button
                    type="button"
                    onClick={handleSimulatePaid}
                    disabled={simulatingPaid}
                    className="w-full h-11 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>
                      {simulatingPaid
                        ? 'Processando baixa automática...'
                        : 'Simular Pagamento Pix e Baixa Automática'}
                    </span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {paymentRoster && <PaymentRosterList roster={paymentRoster} />}
    </div>
  );
}
