import {
  CheckCircle2,
  Clock,
  Grid3X3,
  LockKeyhole,
  LogOut,
  QrCode,
  Ticket,
  Trophy,
  Users,
  Camera,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AdminModal } from './components/AdminModal';
import { ChatPanel } from './components/ChatPanel';
import { DreamPhotos } from './components/DreamPhotos';
import { GamesTab } from './components/GamesTab';
import { NumbersTab } from './components/NumbersTab';
import { OnboardingScreen } from './components/OnboardingScreen';
import { PaymentTab } from './components/PaymentTab';
import { PixConfirmedBanner } from './components/PixConfirmedBanner';
import { AvatarCircle, ProfileModal } from './components/ProfileAvatar';
import { ResultsTab } from './components/ResultsTab';
import { clearAuthedImages } from './lib/authedImage';
import { formatCountdownLabel, formatPhoneDisplay } from './lib/format';
import type { ParticipantPrivate, PoolSummaryResponse } from './types/bolao';

type HubTab = 'payment' | 'numbers' | 'games' | 'results';

/** Payments confirmed from this moment on also show the "Pix reconhecido" banner on the next visit (once per pool). */
const PIX_BANNER_SINCE = Date.parse('2026-12-12T00:00:00-03:00');

export default function App() {
  // Summary of the logged-in participant's own pool (the home screen is neutral and needs none)
  const [summary, setSummary] = useState<PoolSummaryResponse | null>(null);
  const [participantToken, setParticipantToken] = useState<string | null>(null);
  const [participant, setParticipant] = useState<ParticipantPrivate | null>(null);
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [profileOpen, setProfileOpen] = useState(false);
  // Pools this phone takes part in (selector in the header when there is more than one)
  const [myPools, setMyPools] = useState<{ poolId: number; title: string }[]>([]);
  const [switchingPool, setSwitchingPool] = useState(false);

  const [activeTab, setActiveTab] = useState<HubTab>('payment');
  const [adminOpen, setAdminOpen] = useState(
    () => typeof window !== 'undefined' && /^\/admin\/?$/i.test(window.location.pathname)
  );
  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [pixBannerOpen, setPixBannerOpen] = useState(false);
  /** The "Meus sonhos" card is shown (paid + photos on in this pool): desktop gets a side column */
  const [dreamPhotosAvailable, setDreamPhotosAvailable] = useState(false);
  /** Last payment status seen in this tab, to notice the pending -> paid change live */
  const lastPaymentRef = useRef<{ key: string; status: string } | null>(null);

  function handleCloseAdmin() {
    setAdminOpen(false);
    if (typeof window !== 'undefined' && /^\/admin\/?$/i.test(window.location.pathname)) {
      window.history.replaceState({}, '', '/');
    }
  }

  const fetchSummary = useCallback(async () => {
    if (!participantToken) return;
    const res = await fetch('/api/me/summary', {
      headers: { Authorization: `Bearer ${participantToken}` },
    });
    if (res.ok) {
      setSummary((await res.json()) as PoolSummaryResponse);
    }
  }, [participantToken]);

  const fetchMe = useCallback(async (token: string) => {
    const res = await fetch('/api/me', {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.status === 401) {
      setParticipantToken(null);
      setParticipant(null);
      return;
    }
    if (res.ok) {
      const data = (await res.json()) as { participant: ParticipantPrivate };
      setParticipant(data.participant);
    }
  }, []);

  useEffect(() => {
    fetchSummary();
  }, [fetchSummary]);

  useEffect(() => {
    if (participantToken) {
      fetchMe(participantToken);
    }
  }, [participantToken, fetchMe]);

  useEffect(() => {
    if (!participantToken) {
      setMyPools([]);
      return;
    }
    fetch('/api/me/pools', { headers: { Authorization: `Bearer ${participantToken}` } })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { pools?: { poolId: number; title: string }[] } | null) => setMyPools(data?.pools ?? []))
      .catch(() => {});
  }, [participantToken]);

  async function handleSwitchPool(poolId: number) {
    if (!participantToken || poolId === participant?.poolId) return;
    setSwitchingPool(true);
    try {
      const res = await fetch('/api/me/switch-pool', {
        method: 'POST',
        headers: { Authorization: `Bearer ${participantToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ poolId }),
      });
      const data = (await res.json()) as { token?: string; participant?: ParticipantPrivate };
      if (res.ok && data.token && data.participant) {
        setParticipant(data.participant);
        setPhotoUrl(null);
        clearAuthedImages();
        setParticipantToken(data.token);
        setActiveTab('payment');
      }
    } finally {
      setSwitchingPool(false);
    }
  }

  // Profile photo is loaded once per login (not on every refresh), only when the participant has one
  const hasPhoto = participant?.hasPhoto ?? false;
  useEffect(() => {
    if (!participantToken || !hasPhoto) {
      setPhotoUrl(null);
      return;
    }
    let cancelled = false;
    fetch('/api/me/photo', { headers: { Authorization: `Bearer ${participantToken}` } })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { photo?: string | null } | null) => {
        if (!cancelled) setPhotoUrl(data?.photo ?? null);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [participantToken, hasPhoto]);

  // Real-time SSE updates when webhook confirms payment or pool changes
  useEffect(() => {
    const source = new EventSource('/api/events');
    const handleRefresh = () => {
      fetchSummary();
      if (participantToken) {
        fetchMe(participantToken);
      }
    };
    source.addEventListener('pool_updated', handleRefresh);
    source.addEventListener('payment_confirmed', handleRefresh);
    return () => {
      source.close();
    };
  }, [fetchSummary, fetchMe, participantToken]);

  // "Pix reconhecido" banner: shown once per pool, live when the payment is confirmed
  // or on the next visit if the person was away (only for payments after PIX_BANNER_SINCE)
  const participantPhone = participant?.phone;
  const participantPoolId = participant?.poolId;
  const participantPaymentStatus = participant?.paymentStatus;
  const participantPaidAt = participant?.paidAt;
  useEffect(() => {
    if (!participantPhone || participantPoolId === undefined || !participantPaymentStatus) {
      lastPaymentRef.current = null;
      return;
    }
    const key = `${participantPhone}-p${participantPoolId}`;
    const previous = lastPaymentRef.current;
    lastPaymentRef.current = { key, status: participantPaymentStatus };
    if (participantPaymentStatus !== 'paid') return;

    const storageKey = `bolao:pixBannerSeen:${key}`;
    try {
      if (window.localStorage.getItem(storageKey) === '1') return;
    } catch {
      /* storage blocked: still show the live case */
    }
    const confirmedNow = previous?.key === key && previous.status !== 'paid';
    const paidAtMs = participantPaidAt ? Date.parse(participantPaidAt) : NaN;
    const paidRecently = Number.isFinite(paidAtMs) && paidAtMs >= PIX_BANNER_SINCE;
    if (!confirmedNow && !paidRecently) return;
    try {
      window.localStorage.setItem(storageKey, '1');
    } catch {
      /* ignore */
    }
    setPixBannerOpen(true);
  }, [participantPhone, participantPoolId, participantPaymentStatus, participantPaidAt]);

  // Fallback polling while waiting for Pix payment confirmation
  useEffect(() => {
    if (!participantToken || !participant || participant.paymentStatus === 'paid') return;
    if (!participant.pixQrCode) return;

    const timer = setInterval(() => {
      fetchMe(participantToken);
      fetchSummary();
    }, 5000);

    return () => clearInterval(timer);
  }, [participantToken, participant, fetchMe, fetchSummary]);

  function handleAuthenticated(token: string) {
    setParticipantToken(token);
    setActiveTab('payment');
  }

  function handleParticipantUpdated(updated: ParticipantPrivate) {
    setParticipant(updated);
    fetchSummary();
  }

  function handleSignOut() {
    setParticipantToken(null);
    setParticipant(null);
    setSummary(null);
    setPhotoUrl(null);
    setProfileOpen(false);
    setPixBannerOpen(false);
    setDreamPhotosAvailable(false);
    clearAuthedImages();
  }

  function handlePhotoChanged(next: string | null) {
    setPhotoUrl(next);
    setParticipant((current) => (current ? { ...current, hasPhoto: Boolean(next) } : current));
  }

  const adminModal = (
    <AdminModal
      isOpen={adminOpen}
      onClose={handleCloseAdmin}
      adminToken={adminToken}
      onAdminTokenChange={setAdminToken}
      onPoolMutated={fetchSummary}
    />
  );

  // Screen 1: Onboarding & Identification (neutral: no pool data before login)
  if (!participant || !participantToken) {
    return (
      <>
        <OnboardingScreen onAuthenticated={handleAuthenticated} onOpenAdmin={() => setAdminOpen(true)} />
        {adminModal}
      </>
    );
  }

  if (!summary) {
    return (
      <div className="min-h-screen bg-[#F7F8FA] flex items-center justify-center p-6">
        <div className="text-center space-y-2">
          <p className="font-display text-lg font-bold text-slate-900">Bolão da Virada</p>
          <p className="text-sm text-slate-500">Carregando painel do bolão...</p>
        </div>
      </div>
    );
  }

  // Screen 2: Participant Hub
  const countdown = formatCountdownLabel(summary.config.deadlineIso);

  return (
    <div className="min-h-screen bg-[#F7F8FA] text-slate-900 flex flex-col pb-20 lg:pb-10">
      {pixBannerOpen && <PixConfirmedBanner onClose={() => setPixBannerOpen(false)} />}
      {/* Compact Sticky Top Bar (56px <= 15% mobile height) */}
      <header className="sticky top-0 z-30 h-14 bg-white/95 backdrop-blur-md border-b border-slate-200/80">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-full flex items-center justify-between gap-8">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setProfileOpen(true)}
              aria-label="Meu perfil: alterar foto"
              title="Meu perfil"
              className={`rounded-full cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2 shrink-0 ${
                participant.hasPhoto ? '' : 'ring-2 ring-amber-400 ring-offset-2 animate-pulse'
              }`}
            >
              <AvatarCircle
                fullName={participant.fullName}
                photoUrl={photoUrl}
                sizeClass="w-9 h-9"
                textClass="text-xs"
              />
            </button>
            {myPools.length > 1 ? (
              <select
                aria-label="Trocar de bolão"
                value={participant.poolId}
                disabled={switchingPool}
                onChange={(e) => handleSwitchPool(Number(e.target.value))}
                className="font-display text-base sm:text-lg font-bold tracking-tight text-slate-900 bg-transparent border border-slate-200 rounded-lg pl-2 pr-1 h-9 min-w-0 max-w-full truncate cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 disabled:opacity-60"
              >
                {myPools.map((p) => (
                  <option key={p.poolId} value={p.poolId}>
                    {p.title}
                  </option>
                ))}
              </select>
            ) : (
              <span className="font-display text-lg font-bold tracking-tight text-slate-900 truncate min-w-0">
                {summary.config.title}
              </span>
            )}
          </div>

          {/* Desktop inline navigation */}
          <nav className="hidden lg:flex items-center gap-6 text-sm font-medium text-slate-600">
            <button
              type="button"
              onClick={() => setActiveTab('payment')}
              className={`py-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'payment' ? 'text-emerald-700 font-semibold' : 'hover:text-slate-900'
              }`}
            >
              Pagamento Pix
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('numbers')}
              className={`py-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'numbers' ? 'text-emerald-700 font-semibold' : 'hover:text-slate-900'
              }`}
            >
              Meus Números
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('games')}
              className={`py-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'games' ? 'text-emerald-700 font-semibold' : 'hover:text-slate-900'
              }`}
            >
              Jogos
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('results')}
              className={`py-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'results' ? 'text-emerald-700 font-semibold' : 'hover:text-slate-900'
              }`}
            >
              Resultado
            </button>
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setAdminOpen(true)}
              aria-label="Área do administrador"
              className="h-9 px-3 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LockKeyhole className="w-3.5 h-3.5" />
              <span>Admin</span>
            </button>
            <button
              type="button"
              onClick={handleSignOut}
              className="h-9 px-3 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sair</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 pt-5 space-y-5">
        {/* Executive Participant Status Summary */}
        <section className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-6">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                <span>{summary.config.title}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">{formatPhoneDisplay(participant.phone)}</span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">{countdown.label}</span>
              </div>
              <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-900 mt-1">
                Olá, {participant.fullName}
              </h1>
              {/* Shown only while the participant has no profile photo; disappears as soon as one is saved */}
              {!participant.hasPhoto && (
                <button
                  type="button"
                  onClick={() => setProfileOpen(true)}
                  className="mt-2.5 inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-amber-50 border border-amber-300 text-sm font-semibold text-amber-900 hover:bg-amber-100 cursor-pointer text-left"
                >
                  <Camera className="w-4 h-4 text-amber-700 shrink-0" />
                  <span>Coloque sua foto: toque no círculo com suas iniciais, no topo à esquerda, ou aqui.</span>
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-4 sm:gap-6 text-sm">
              <div
                aria-label={`${summary.kpis.totalParticipants} participantes cadastrados, ${summary.kpis.paidCount} pagaram o Pix`}
                className="flex items-center gap-2 text-left"
              >
                <Users className="w-5 h-5 text-slate-600 shrink-0" />
                <div>
                  <p className="text-[11px] text-slate-500">Participantes</p>
                  <p className="text-xs font-semibold text-slate-900 tabular-nums">
                    {summary.kpis.totalParticipants} cadastrados ·{' '}
                    <span className="text-emerald-700">{summary.kpis.paidCount} pagaram</span>
                  </p>
                </div>
              </div>

              <div className="h-7 w-px bg-slate-200 hidden sm:block" aria-hidden="true" />

              <button
                type="button"
                onClick={() => setActiveTab('payment')}
                className="flex items-center gap-2 text-left cursor-pointer group"
              >
                {participant.paymentStatus === 'paid' ? (
                  <CheckCircle2 className="w-5 h-5 text-[#00875A] shrink-0" />
                ) : (
                  <Clock className="w-5 h-5 text-amber-600 shrink-0" />
                )}
                <div>
                  <p className="text-[11px] text-slate-500">Seu Pagamento</p>
                  <p
                    className={`text-xs font-semibold group-hover:underline ${
                      participant.paymentStatus === 'paid' ? 'text-emerald-700' : 'text-amber-700'
                    }`}
                  >
                    {participant.paymentStatus === 'paid' ? 'Pix Pago' : 'Aguardando Pagamento'}
                  </p>
                </div>
              </button>

              <div className="h-7 w-px bg-slate-200 hidden sm:block" aria-hidden="true" />

              <button
                type="button"
                onClick={() => setActiveTab('numbers')}
                className="flex items-center gap-2 text-left cursor-pointer group"
              >
                {participant.numbersStatus === 'submitted' ? (
                  <CheckCircle2 className="w-5 h-5 text-[#00875A] shrink-0" />
                ) : (
                  <Grid3X3 className="w-5 h-5 text-amber-600 shrink-0" />
                )}
                <div>
                  <p className="text-[11px] text-slate-500">Palpites</p>
                  <p
                    className={`text-xs font-semibold group-hover:underline ${
                      participant.numbersStatus === 'submitted' ? 'text-emerald-700' : 'text-amber-700'
                    }`}
                  >
                    {participant.numbersStatus === 'submitted'
                      ? `${participant.numbers.length} Dezenas Enviadas`
                      : 'Falta Escolher Números'}
                  </p>
                </div>
              </button>
            </div>
          </div>
        </section>

        {/* Tab content + "Meus sonhos" photos: side column on desktop, row of thumbnails above the tab on mobile */}
        <div
          className={`flex flex-col gap-5 ${
            dreamPhotosAvailable ? 'lg:grid lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start' : ''
          }`}
        >
          <aside className={dreamPhotosAvailable ? 'lg:sticky lg:top-20 lg:col-start-2 lg:row-start-1' : 'hidden'}>
            <DreamPhotos
              token={participantToken}
              poolId={participant.poolId}
              paymentStatus={participant.paymentStatus}
              configVersion={summary.config.updatedAt}
              onAvailableChange={setDreamPhotosAvailable}
            />
          </aside>
          <div className="min-w-0 space-y-5 lg:col-start-1 lg:row-start-1">
        {/* Active Tab Content */}
        {activeTab === 'payment' && (
          <PaymentTab
            participant={participant}
            config={summary.config}
            isPastDeadline={summary.kpis.isPastDeadline}
            token={participantToken}
            onParticipantUpdated={handleParticipantUpdated}
            onGoToNumbers={() => setActiveTab('numbers')}
            paymentRoster={summary.paymentRoster ?? null}
          />
        )}

        {activeTab === 'numbers' && (
          <NumbersTab
            participant={participant}
            config={summary.config}
            isPastDeadline={summary.kpis.isPastDeadline}
            token={participantToken}
            onParticipantUpdated={handleParticipantUpdated}
            onGoToPayment={() => setActiveTab('payment')}
            numberRanking={summary.numberRanking ?? null}
          />
        )}

        {activeTab === 'games' && <GamesTab summary={summary} />}

        {activeTab === 'results' && <ResultsTab summary={summary} />}
          </div>
        </div>
      </main>

      {/* Fixed Mobile Thumb-Zone Bottom Tab Bar (60px height, 4 destinations) */}
      <nav
        aria-label="Navegação principal"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200 pb-safe"
      >
        <div className="grid grid-cols-4 h-[60px]">
          <button
            type="button"
            onClick={() => setActiveTab('payment')}
            className={`flex flex-col items-center justify-center gap-0.5 cursor-pointer ${
              activeTab === 'payment' ? 'text-[#00875A]' : 'text-slate-500'
            }`}
          >
            <QrCode className="w-5 h-5" />
            <span className="text-[10px] font-medium tracking-tight whitespace-nowrap">
              Pix
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('numbers')}
            className={`flex flex-col items-center justify-center gap-0.5 cursor-pointer ${
              activeTab === 'numbers' ? 'text-[#00875A]' : 'text-slate-500'
            }`}
          >
            <Grid3X3 className="w-5 h-5" />
            <span className="text-[10px] font-medium tracking-tight whitespace-nowrap">
              Números
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('games')}
            className={`flex flex-col items-center justify-center gap-0.5 cursor-pointer ${
              activeTab === 'games' ? 'text-[#00875A]' : 'text-slate-500'
            }`}
          >
            <Ticket className="w-5 h-5" />
            <span className="text-[10px] font-medium tracking-tight whitespace-nowrap">
              Jogos
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('results')}
            className={`flex flex-col items-center justify-center gap-0.5 cursor-pointer ${
              activeTab === 'results' ? 'text-[#00875A]' : 'text-slate-500'
            }`}
          >
            <Trophy className="w-5 h-5" />
            <span className="text-[10px] font-medium tracking-tight whitespace-nowrap">
              Resultado
            </span>
          </button>
        </div>
      </nav>

      <ChatPanel
        token={participantToken}
        poolId={participant.poolId}
        firstName={participant.fullName.trim().split(' ')[0] || 'participante'}
      />

      <ProfileModal
        isOpen={profileOpen}
        onClose={() => setProfileOpen(false)}
        fullName={participant.fullName}
        phone={participant.phone}
        photoUrl={photoUrl}
        token={participantToken}
        onPhotoChanged={handlePhotoChanged}
      />

      {adminModal}
    </div>
  );
}
