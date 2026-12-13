import { ArrowRight, BadgeCheck, BookOpen, CheckCircle2, Trophy, Grid3X3, Info, LockKeyhole, QrCode, ShieldCheck } from 'lucide-react';
import defaultBanner from '../assets/images/banner-bolao.webp';
import { useEffect, useState, type FormEvent } from 'react';
import { formatBRL, formatPhoneInputMask } from '../lib/format';

// Neutral home screen: no pool data is shown before login. After entering, each participant sees only their own pool.
interface OnboardingScreenProps {
  onAuthenticated: (token: string) => void;
  onOpenAdmin: () => void;
}

type EntryMode = 'new' | 'returning';

export function OnboardingScreen({ onAuthenticated, onOpenAdmin }: OnboardingScreenProps) {
  const [entryMode, setEntryMode] = useState<EntryMode>('new');
  const [phoneInput, setPhoneInput] = useState('');
  const [fullName, setFullName] = useState('');
  const [phoneFound, setPhoneFound] = useState(false);
  const [notFoundNotice, setNotFoundNotice] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [bannerLoadFailed, setBannerLoadFailed] = useState(false);
  // Each pool has its own link (?b=<code>): new registrations go to that pool. Without a code, the default pool.
  const [poolCode] = useState(() =>
    typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('b')?.trim() ?? '' : ''
  );
  const [poolTitle, setPoolTitle] = useState('Bolão da Virada');
  const [invalidLink, setInvalidLink] = useState(false);
  // Participation amount of the pool of this link (each pool sets its own)
  const [participationAmount, setParticipationAmount] = useState<number | null>(null);
  // Cover set by the admin for this pool; null = default banner
  const [coverUrl, setCoverUrl] = useState<string | null>(null);
  // Wait for the pool data before drawing the banner, so the default image never flashes before a custom cover
  const [poolLoaded, setPoolLoaded] = useState(false);
  const [organizerName, setOrganizerName] = useState<string | null>(null);

  useEffect(() => {
    const query = poolCode ? `?b=${encodeURIComponent(poolCode)}` : '';
    fetch(`/api/pool/summary${query}`)
      .then((r) => (r.ok ? r.json() : null))
      .then(
        (data: { title?: string | null; participationAmount?: number; coverUrl?: string | null; organizerName?: string | null; invalidLink?: boolean } | null) => {
        setOrganizerName(data?.organizerName ?? null);
        if (data?.title) setPoolTitle(data.title);
        setCoverUrl(data?.coverUrl ?? null);
        setParticipationAmount(typeof data?.participationAmount === 'number' ? data.participationAmount : null);
        setInvalidLink(Boolean(data?.invalidLink));
      })
      .catch(() => {})
      .finally(() => setPoolLoaded(true));
  }, [poolCode]);

  function switchMode(mode: EntryMode) {
    setEntryMode(mode);
    setError(null);
    setPhoneFound(false);
    setNotFoundNotice(false);
  }

  async function handleCheckPhone(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setNotFoundNotice(false);
    setSubmitting(true);

    try {
      const response = await fetch('/api/participants/check-phone', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: phoneInput, poolCode: poolCode || undefined }),
      });
      const data = (await response.json()) as {
        found?: boolean;
        error?: string;
      };
      if (!response.ok) {
        setError(data.error || 'Não foi possível verificar o telefone.');
        return;
      }

      if (!data.found) {
        setPhoneFound(false);
        setNotFoundNotice(true);
        setEntryMode('new');
        return;
      }

      setPhoneFound(true);
    } catch {
      setError('Falha de conexão com o servidor. Tente novamente.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      const response = await fetch('/api/participants/enter', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phone: phoneInput,
          fullName,
          poolCode,
        }),
      });
      const data = (await response.json()) as { token?: string; error?: string };
      if (!response.ok || !data.token) {
        setError(data.error || 'Não foi possível validar seus dados.');
        return;
      }
      onAuthenticated(data.token);
    } catch {
      setError('Falha de conexão com o servidor. Tente novamente.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#F7F8FA] text-slate-900 flex flex-col">
      <header className="w-full border-b border-slate-200/80 bg-white/90 backdrop-blur-md">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-8">
          <span className="font-display text-lg font-bold tracking-tight text-slate-900 truncate min-w-0">
            {poolTitle}
          </span>

          <div className="flex items-center gap-2 sm:gap-5 shrink-0">
            <button
              type="button"
              onClick={onOpenAdmin}
              aria-label="Área do administrador"
              className="h-9 px-3 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <LockKeyhole className="w-3.5 h-3.5" />
              <span>Admin</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-6 lg:py-12">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-10 items-stretch">
          {/* Left column: Pool overview & visual anchor */}
          <section className="lg:col-span-7 flex flex-col justify-between bg-white rounded-2xl border border-slate-200/80 overflow-hidden">
            <div className="relative h-48 sm:h-64 w-full bg-slate-900 overflow-hidden">
              {!poolLoaded ? null : !bannerLoadFailed ? (
                <img
                  src={coverUrl ?? defaultBanner}
                  alt={coverUrl ? `Capa do ${poolTitle}` : 'Esferas de loteria em verde esmeralda e dourado'}
                  referrerPolicy="no-referrer"
                  onError={() => setBannerLoadFailed(true)}
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full bg-gradient-to-br from-slate-900 via-emerald-950 to-slate-900 flex items-center justify-center">
                  <span className="font-display text-2xl font-bold text-emerald-200/90">Mega da Virada</span>
                </div>
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/45 to-transparent" />
              <div className="absolute bottom-0 left-0 right-0 p-5 sm:p-7 text-white">
                <p className="text-xs text-emerald-200 font-medium mb-1.5">Mega da Virada · Bolão entre amigos</p>
                <h1 className="font-display text-2xl sm:text-3xl lg:text-4xl font-bold tracking-tight text-white [text-wrap:balance]">
                  {poolTitle}
                </h1>
                {participationAmount !== null && !invalidLink && (
                  <p className="mt-2.5 inline-flex items-baseline gap-1.5 rounded-lg bg-white/15 backdrop-blur-sm px-3 py-1.5">
                    <span className="text-xs text-emerald-100">Participação</span>
                    <span className="font-display text-lg font-bold tabular-nums text-white">
                      {formatBRL(participationAmount)}
                    </span>
                  </p>
                )}
              </div>
            </div>

            <div className="p-5 sm:p-7 flex-1 flex flex-col gap-5">
              <p className="text-sm text-slate-600 leading-relaxed">
                Entre com seu celular para ver o prazo e as regras do seu bolão.
              </p>

              <div className="flex items-start gap-3">
                <QrCode className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
                <div>
                  <p className="text-sm font-semibold text-slate-900">1. Pague sua participação via Pix</p>
                  <p className="text-sm text-slate-600 leading-relaxed mt-0.5">
                    {participationAmount !== null && !invalidLink
                      ? `QR Code ou Pix Copia e Cola de ${formatBRL(participationAmount)}, gerados na hora.`
                      : 'QR Code ou Pix Copia e Cola gerados na hora, no valor definido pelo organizador.'}
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3">
                <ShieldCheck className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
                <div>
                  <p className="text-sm font-semibold text-slate-900">2. Confirmação automática</p>
                  <p className="text-sm text-slate-600 leading-relaxed mt-0.5">
                    Sem comprovante no WhatsApp: o pagamento é validado pelo Mercado Pago.
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3">
                <Grid3X3 className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
                <div>
                  <p className="text-sm font-semibold text-slate-900">3. Escolha suas dezenas</p>
                  <p className="text-sm text-slate-600 leading-relaxed mt-0.5">
                    Seus números entram no fechamento coletivo de jogos do bolão.
                  </p>
                </div>
              </div>

              {/* Payment outside the app: the organizer marks it as paid in the admin area */}
              <div className="flex items-start gap-3 p-3.5 rounded-xl bg-amber-50 border border-amber-200">
                <Info className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
                <div>
                  <p className="text-sm font-semibold text-amber-900">Não conseguiu pagar pelo Pix do app?</p>
                  <p className="text-sm text-amber-900/90 leading-relaxed mt-0.5">
                    Faça seu cadastro aqui e transfira o valor diretamente para{' '}
                    <strong>{organizerName ?? 'o organizador'}</strong>. Assim que o pagamento for confirmado, ele
                    atualiza seu cadastro manualmente e você já pode escolher seus números.
                  </p>
                </div>
              </div>

              {/* Rules shown on every pool link (the amount is already shown in the cover badge and step 1) */}
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                <p className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <BookOpen className="w-5 h-5 text-emerald-700 shrink-0" />
                  Como funciona o bolão
                </p>
                <div className="flex items-start gap-2.5">
                  <BadgeCheck className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                  <p className="text-sm text-slate-700 leading-relaxed">
                    <strong className="text-slate-900">Regra de participação:</strong> a participação só vale depois que
                    o pagamento for confirmado.
                  </p>
                </div>
                <div className="flex items-start gap-2.5">
                  <Trophy className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                  <p className="text-sm text-slate-700 leading-relaxed">
                    <strong className="text-slate-900">Divisão do prêmio:</strong> se o bolão for premiado, o valor total
                    é dividido em cotas iguais entre todos os participantes com pagamento confirmado.
                  </p>
                </div>
              </div>
            </div>
          </section>

          {/* Right column: New registration vs Returning/Paid participant lookup */}
          <section className="lg:col-span-5 bg-white rounded-2xl border border-slate-200/80 p-5 sm:p-7 flex flex-col justify-between">
            <div>
              {/* Segmented switcher: New vs Already Participated / Paid */}
              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl mb-5">
                <button
                  type="button"
                  onClick={() => switchMode('new')}
                  className={`flex-1 py-2 px-3 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                    entryMode === 'new' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Participar
                </button>
                <button
                  type="button"
                  onClick={() => switchMode('returning')}
                  className={`flex-1 py-2 px-3 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                    entryMode === 'returning' ? 'bg-white text-emerald-800 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Já paguei / Entrar
                </button>
              </div>

              {invalidLink && (
                <div
                  role="alert"
                  className="mb-4 p-3.5 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800"
                >
                  Este link de bolão não é válido. Peça ao organizador o link correto para se cadastrar. Se você já
                  participa, use "Já paguei / Entrar".
                </div>
              )}

              {entryMode === 'new' ? (
                <>
                  <p className="text-xs font-medium text-emerald-700 mb-1">
                    Acesso em 30 segundos · Sem senha
                  </p>
                  <h2 className="font-display text-xl sm:text-2xl font-bold text-slate-900 [text-wrap:balance]">
                    Participar do Bolão
                  </h2>
                  <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">
                    Informe seu celular e nome completo para acessar seu painel, gerar o Pix da sua participação e, após confirmação, escolher suas dezenas.
                  </p>

                  {notFoundNotice && (
                    <div className="mt-4 p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs sm:text-sm text-amber-900">
                      Este celular ainda não está na lista do bolão. Preencha seu nome completo abaixo para se cadastrar.
                    </div>
                  )}

                  <form onSubmit={handleSubmit} className="mt-5 space-y-4">
                    <div>
                      <label htmlFor="participant-phone" className="block text-sm font-medium text-slate-800 mb-1.5">
                        Celular com DDD
                      </label>
                      <input
                        id="participant-phone"
                        type="tel"
                        inputMode="numeric"
                        autoComplete="tel"
                        required
                        placeholder="(11) 99999-8888"
                        value={phoneInput}
                        onChange={(e) => setPhoneInput(formatPhoneInputMask(e.target.value))}
                        className="w-full h-12 px-4 rounded-xl border border-slate-300 bg-white text-slate-900 font-mono text-base focus:outline-none focus:ring-2 focus:ring-emerald-600 focus:border-emerald-600"
                      />
                    </div>

                    <div>
                      <label htmlFor="participant-name" className="block text-sm font-medium text-slate-800 mb-1.5">
                        Nome completo
                      </label>
                      <input
                        id="participant-name"
                        type="text"
                        autoComplete="name"
                        required
                        placeholder="Ex: João da Silva"
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        className="w-full h-12 px-4 rounded-xl border border-slate-300 bg-white text-slate-900 text-base focus:outline-none focus:ring-2 focus:ring-emerald-600 focus:border-emerald-600"
                      />
                      <p className="text-xs text-slate-500 mt-1">
                        Usado para conferir a titularidade no comprovante Pix do Mercado Pago.
                      </p>
                    </div>

                    {error && (
                      <div
                        role="alert"
                        className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800"
                      >
                        {error}
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={submitting}
                      className="w-full h-12 px-5 rounded-xl bg-[#00875A] hover:bg-[#00734C] active:scale-[0.99] text-white font-semibold text-sm flex items-center justify-center gap-2 transition-all cursor-pointer disabled:opacity-60"
                    >
                      <span>{submitting ? 'Confirmando acesso...' : 'Confirmar e Entrar'}</span>
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  </form>
                </>
              ) : (
                <>
                  <p className="text-xs font-medium text-emerald-700 mb-1">
                    Consulta de participante na lista
                  </p>
                  <h2 className="font-display text-xl sm:text-2xl font-bold text-slate-900 [text-wrap:balance]">
                    Acessar Meu Painel
                  </h2>
                  <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">
                    Digite seu celular para conferirmos se você já está na lista e liberar seu acesso ao menu.
                  </p>

                  {!phoneFound ? (
                    <form onSubmit={handleCheckPhone} className="mt-5 space-y-4">
                      <div>
                        <label htmlFor="lookup-phone" className="block text-sm font-medium text-slate-800 mb-1.5">
                          Celular cadastrado (com DDD)
                        </label>
                        <input
                          id="lookup-phone"
                          type="tel"
                          inputMode="numeric"
                          autoComplete="tel"
                          required
                          placeholder="(11) 99999-8888"
                          value={phoneInput}
                          onChange={(e) => setPhoneInput(formatPhoneInputMask(e.target.value))}
                          className="w-full h-12 px-4 rounded-xl border border-slate-300 bg-white text-slate-900 font-mono text-base focus:outline-none focus:ring-2 focus:ring-emerald-600 focus:border-emerald-600"
                        />
                      </div>

                      {error && (
                        <div
                          role="alert"
                          className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800"
                        >
                          {error}
                        </div>
                      )}

                      <button
                        type="submit"
                        disabled={submitting}
                        className="w-full h-12 px-5 rounded-xl bg-[#00875A] hover:bg-[#00734C] active:scale-[0.99] text-white font-semibold text-sm flex items-center justify-center gap-2 transition-all cursor-pointer disabled:opacity-60"
                      >
                        <span>{submitting ? 'Verificando lista...' : 'Verificar Telefone'}</span>
                        <ArrowRight className="w-4 h-4" />
                      </button>
                    </form>
                  ) : (
                    <form onSubmit={handleSubmit} className="mt-5 space-y-4">
                      <div className="p-3.5 rounded-xl border bg-emerald-50 border-emerald-200 text-emerald-900 flex items-start gap-2.5 text-sm">
                        <CheckCircle2 className="w-5 h-5 text-[#00875A] shrink-0 mt-0.5" />
                        <div>
                          <p className="font-semibold">
                            Cadastro localizado na lista!
                          </p>
                          <p className="text-xs mt-0.5 opacity-90">
                            Por segurança, confirme apenas seu primeiro nome para abrir o menu e ver o status do seu pagamento.
                          </p>
                        </div>
                      </div>

                      <div>
                        <label htmlFor="confirm-first-name" className="block text-sm font-medium text-slate-800 mb-1.5">
                          Seu primeiro nome
                        </label>
                        <input
                          id="confirm-first-name"
                          type="text"
                          autoComplete="given-name"
                          required
                          placeholder="Ex: João"
                          value={fullName}
                          onChange={(e) => setFullName(e.target.value)}
                          className="w-full h-12 px-4 rounded-xl border border-slate-300 bg-white text-slate-900 text-base focus:outline-none focus:ring-2 focus:ring-emerald-600 focus:border-emerald-600"
                        />
                      </div>

                      {error && (
                        <div
                          role="alert"
                          className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800"
                        >
                          {error}
                        </div>
                      )}

                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setPhoneFound(false);
                            setError(null);
                          }}
                          className="h-12 px-4 rounded-xl border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                        >
                          Trocar número
                        </button>
                        <button
                          type="submit"
                          disabled={submitting}
                          className="flex-1 h-12 px-5 rounded-xl bg-[#00875A] hover:bg-[#00734C] text-white font-semibold text-sm flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                        >
                          <span>{submitting ? 'Entrando...' : 'Acessar Menu'}</span>
                          <ArrowRight className="w-4 h-4" />
                        </button>
                      </div>
                    </form>
                  )}
                </>
              )}
            </div>

          </section>
        </div>
      </main>
    </div>
  );
}
