import {
  Camera,
  Check,
  CheckCircle2,
  Copy,
  BarChart3,
  Download,
  FlaskConical,
  KeyRound,
  Layers,
  Loader2,
  LockKeyhole,
  Pencil,
  Plus,
  RefreshCw,
  Settings,
  ShieldCheck,
  Sparkles,
  Star,
  Ticket,
  Trash2,
  Trophy,
  Upload,
  X,
  MessageCircle,
  Heart,
} from 'lucide-react';
import { useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from 'react';
import { PoolCoverEditor } from './PoolCoverEditor';
import { NumberRankingAdmin } from './NumberRankingAdmin';
import { PaymentRosterAdmin } from './PaymentRosterAdmin';
import { SecuritySettingsAdmin } from './SecuritySettingsAdmin';
import { ChatSettingsAdmin, type ChatSettingsValue } from './ChatSettingsAdmin';
import { AdminDreamPhotos } from './AdminDreamPhotos';
import { PhotoSettingsAdmin } from './PhotoSettingsAdmin';
import { AdminParticipantPhoto, clearAdminPhotoCache } from './AdminParticipantPhoto';
import { formatBRL, formatDateTimeBR, formatPhoneDisplay, formatPhoneInputMask, padDezena } from '../lib/format';
import type {
  AdminParticipantRow,
  NumberRanking,
  OfficialGame,
  PaymentEventRow,
  PoolConfig,
  PoolListItem,
  PoolSummaryResponse,
  PhotoSettings,
  PhotoUsage,
} from '../types/bolao';
import { TransparencyTab } from './TransparencyTab';

interface AdminModalProps {
  isOpen: boolean;
  onClose: () => void;
  adminToken: string | null;
  onAdminTokenChange: (token: string | null) => void;
  onPoolMutated: () => void;
}

interface AdminOverviewData {
  selectedPoolId: number;
  defaultPoolId: number;
  pools: PoolListItem[];
  config: PoolConfig;
  coverUrl?: string | null;
  numberRanking?: NumberRanking | null;
  sseMaxPerIp?: number;
  chatSettings?: ChatSettingsValue;
  chatConfigured?: boolean;
  chatQuestionsToday?: number;
  photoSettings?: PhotoSettings;
  photoUsage?: PhotoUsage;
  organizer?: { name: string; phone: string } | null;
  participants: AdminParticipantRow[];
  events: PaymentEventRow[];
  summary: PoolSummaryResponse;
  webhookUrl?: string | null;
  webhookSecretConfigured?: boolean;
}

interface RecognizedDraftGame {
  draftId: string;
  fileName: string;
  numbers: number[];
  ticketCode: string;
  receiptImageData: string;
}

async function compressImageToDataUrl(file: File): Promise<string> {
  const rawUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Falha ao ler arquivo de imagem.'));
      }
    };
    reader.onerror = () => reject(new Error('Não foi possível abrir a imagem selecionada.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Arquivo não é uma imagem válida.'));
    image.src = rawUrl;
  });

  const maxSide = 1600;
  const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
  const width = Math.max(1, Math.round(img.width * scale));
  const height = Math.max(1, Math.round(img.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return rawUrl;
  }

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);

  let dataUrl = canvas.toDataURL('image/jpeg', 0.86);
  if (dataUrl.length > 2_200_000) {
    dataUrl = canvas.toDataURL('image/jpeg', 0.72);
  }
  if (dataUrl.length > 2_700_000) {
    throw new Error(`A foto "${file.name}" ficou muito pesada mesmo após compressão.`);
  }
  return dataUrl;
}

export function AdminModal({
  isOpen,
  onClose,
  adminToken,
  onAdminTokenChange,
  onPoolMutated,
}: AdminModalProps) {
  const [needsBootstrap, setNeedsBootstrap] = useState(false);
  const [adminPhone, setAdminPhone] = useState('');
  const [adminName, setAdminName] = useState('');
  const [passcode, setPasscode] = useState('');
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [overview, setOverview] = useState<AdminOverviewData | null>(null);
  // Pool being managed; sent as X-Pool-Id on every admin request (null = server picks the default pool)
  const [selectedPoolId, setSelectedPoolId] = useState<number | null>(null);
  const poolHeader = selectedPoolId ? String(selectedPoolId) : '';
  /** Participant whose "Meus sonhos" photos are open in the gallery */
  const [photosOf, setPhotosOf] = useState<{ phone: string; fullName: string } | null>(null);
  const [section, setSection] = useState<
    'participants' | 'transparency' | 'games' | 'config' | 'chat' | 'photos' | 'pools' | 'results' | 'mercadopago' | 'access'
  >('participants');

  const [copiedPoolLink, setCopiedPoolLink] = useState<number | null>(null);

  // Manual participant form state
  const [addPhone, setAddPhone] = useState('');
  const [addName, setAddName] = useState('');
  const [addPaid, setAddPaid] = useState(false);
  const [addingParticipant, setAddingParticipant] = useState(false);

  // Change password form state
  const [pwdCurrent, setPwdCurrent] = useState('');
  const [pwdNew, setPwdNew] = useState('');
  const [pwdConfirm, setPwdConfirm] = useState('');
  const [savingPwd, setSavingPwd] = useState(false);

  // New pool form state
  const [newTitle, setNewTitle] = useState('');
  const [newAmount, setNewAmount] = useState('50');
  const [newDeadline, setNewDeadline] = useState('');
  const [newBetSize, setNewBetSize] = useState('7');
  const [newRules, setNewRules] = useState('');
  const [newMakeDefault, setNewMakeDefault] = useState(false);
  const [creatingPool, setCreatingPool] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Mercado Pago verify state
  const [mpChecking, setMpChecking] = useState(false);
  const [mpVerifyResult, setMpVerifyResult] = useState<{
    configured: boolean;
    connected: boolean;
    accountId?: string;
    nickname?: string;
    siteId?: string;
    error?: string;
  } | null>(null);
  const [copiedWebhook, setCopiedWebhook] = useState(false);
  const [simWebhookPhone, setSimWebhookPhone] = useState('');
  const [simWebhookPayer, setSimWebhookPayer] = useState('');
  const [simulatingWebhook, setSimulatingWebhook] = useState(false);
  const [syncingPending, setSyncingPending] = useState(false);

  // Config form state
  const [cfgTitle, setCfgTitle] = useState('');
  const [cfgAmount, setCfgAmount] = useState('50');
  const [cfgDeadline, setCfgDeadline] = useState('');
  const [cfgBetSize, setCfgBetSize] = useState('7');
  const [cfgRules, setCfgRules] = useState('');
  const [savingCfg, setSavingCfg] = useState(false);

  // Photo recognition & batch publishing state
  const [recognizingProgress, setRecognizingProgress] = useState<{
    current: number;
    total: number;
    fileName: string;
  } | null>(null);
  const [recognizedDrafts, setRecognizedDrafts] = useState<RecognizedDraftGame[]>([]);
  const [editingDraftId, setEditingDraftId] = useState<string | null>(null);
  const [publishingBatch, setPublishingBatch] = useState(false);

  // Manual ticket registration form state
  const [manualNumbersInput, setManualNumbersInput] = useState('');
  const [ticketCodeInput, setTicketCodeInput] = useState('');
  const [receiptDataUrl, setReceiptDataUrl] = useState<string | null>(null);
  const [addingGame, setAddingGame] = useState(false);
  const [generatingDesdobramento, setGeneratingDesdobramento] = useState(false);

  // Drawn numbers state (Admin-only)
  const [drawnSelected, setDrawnSelected] = useState<number[]>([]);
  const [savingDrawn, setSavingDrawn] = useState(false);

  // Participants' photos are kept only while the admin area is open and logged in
  useEffect(() => {
    if (!isOpen || !adminToken) clearAdminPhotoCache();
  }, [isOpen, adminToken]);

  useEffect(() => {
    if (!isOpen) return;
    setAuthError(null);
    setErrorMsg(null);
    setFeedback(null);

    fetch('/api/admin/status')
      .then((r) => r.json())
      .then((data: { needsFirstRunBootstrap?: boolean }) => {
        setNeedsBootstrap(Boolean(data.needsFirstRunBootstrap));
      })
      .catch(() => {});

    if (adminToken) {
      loadOverview(adminToken);
    }
  }, [isOpen, adminToken]);

  async function loadOverview(token: string, poolId: number | null = selectedPoolId) {
    try {
      const res = await fetch('/api/admin/overview', {
        headers: { Authorization: `Bearer ${token}`, 'X-Pool-Id': poolId ? String(poolId) : '' },
      });
      if (res.status === 401) {
        onAdminTokenChange(null);
        return;
      }
      const data = (await res.json()) as AdminOverviewData;
      setOverview(data);
      setSelectedPoolId(data.selectedPoolId);
      setCfgTitle(data.config.title);
      setCfgAmount(String(data.config.participationAmount));
      const dt = new Date(data.config.deadlineIso);
      if (!Number.isNaN(dt.getTime())) {
        const localIso = new Date(dt.getTime() - dt.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
        setCfgDeadline(localIso);
      }
      setCfgBetSize(String(data.config.betStrategySize));
      setCfgRules(data.config.rulesSummary);
      setDrawnSelected(data.config.drawnNumbers);
    } catch {
      setErrorMsg('Erro ao carregar dados do organizador.');
    }
  }

  const drawnPreviewStats = useMemo(() => {
    if (!overview || drawnSelected.length === 0) {
      return { bestHits: 0, senaCount: 0, quinaCount: 0, quadraCount: 0 };
    }
    const drawSet = new Set(drawnSelected);
    let bestHits = 0;
    let senaCount = 0;
    let quinaCount = 0;
    let quadraCount = 0;
    for (const g of overview.summary.officialGames) {
      const hits = g.numbers.filter((n) => drawSet.has(n)).length;
      if (hits > bestHits) bestHits = hits;
      if (hits === 6) senaCount += 1;
      else if (hits === 5) quinaCount += 1;
      else if (hits === 4) quadraCount += 1;
    }
    return { bestHits, senaCount, quinaCount, quadraCount };
  }, [overview, drawnSelected]);

  async function handleAuthSubmit(e: FormEvent) {
    e.preventDefault();
    setAuthError(null);
    setAuthLoading(true);
    try {
      const endpoint = needsBootstrap ? '/api/admin/bootstrap' : '/api/admin/login';
      const payload = needsBootstrap
        ? { phone: adminPhone, name: adminName, passcode }
        : { phone: adminPhone, passcode };
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as { token?: string; error?: string };
      if (!res.ok || !data.token) {
        setAuthError(data.error || 'Falha na autenticação.');
        return;
      }
      setPasscode('');
      onAdminTokenChange(data.token);
    } catch {
      setAuthError('Erro de conexão.');
    } finally {
      setAuthLoading(false);
    }
  }

  async function handleSaveConfig(e: FormEvent) {
    e.preventDefault();
    if (!adminToken) return;
    setSavingCfg(true);
    setErrorMsg(null);
    setFeedback(null);

    try {
      const deadlineIso = new Date(cfgDeadline).toISOString();
      const res = await fetch('/api/admin/config', {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${adminToken}`, 'X-Pool-Id': poolHeader,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          title: cfgTitle,
          participationAmount: Number(cfgAmount),
          deadlineIso,
          betStrategySize: Number(cfgBetSize),
          rulesSummary: cfgRules,
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setErrorMsg(data.error || 'Falha ao salvar configurações.');
        return;
      }
      setFeedback('Configurações e regras do bolão atualizadas.');
      await loadOverview(adminToken);
      onPoolMutated();
    } catch {
      setErrorMsg('Erro ao salvar configurações.');
    } finally {
      setSavingCfg(false);
    }
  }

  async function handleRemoveParticipant(p: AdminParticipantRow) {
    if (!adminToken) return;
    const warning =
      p.paymentStatus === 'paid'
        ? `Remover ${p.fullName}? Ele(a) JÁ PAGOU: a devolução do dinheiro, se houver, é feita por fora do app. Esta ação não pode ser desfeita.`
        : `Remover ${p.fullName} do bolão? Esta ação não pode ser desfeita.`;
    if (!window.confirm(warning)) return;
    setErrorMsg(null);
    setFeedback(null);
    const res = await fetch(`/api/admin/participants/${encodeURIComponent(p.phone)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminToken}`, 'X-Pool-Id': poolHeader },
    });
    if (res.ok) {
      setFeedback(`${p.fullName} removido(a) do bolão.`);
      await loadOverview(adminToken);
      onPoolMutated();
    } else {
      const data = (await res.json()) as { error?: string };
      setErrorMsg(data.error || 'Não foi possível remover.');
    }
  }

  async function handleMarkPaidManually(p: AdminParticipantRow) {
    if (!adminToken) return;
    if (
      !window.confirm(
        `Marcar ${p.fullName} como pago? Use quando o valor foi recebido por fora do Pix (dinheiro, transferência etc.).`
      )
    )
      return;
    setErrorMsg(null);
    setFeedback(null);
    const res = await fetch(`/api/admin/participants/${encodeURIComponent(p.phone)}/mark-paid`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}`, 'X-Pool-Id': poolHeader },
    });
    if (res.ok) {
      setFeedback(`${p.fullName} marcado(a) como pago (recebido por fora do Pix).`);
      await loadOverview(adminToken);
      onPoolMutated();
    } else {
      const data = (await res.json()) as { error?: string };
      setErrorMsg(data.error || 'Não foi possível marcar como pago.');
    }
  }

  async function handleAddParticipant(e: FormEvent) {
    e.preventDefault();
    if (!adminToken) return;
    setAddingParticipant(true);
    setErrorMsg(null);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/participants', {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}`, 'X-Pool-Id': poolHeader, 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: addPhone, fullName: addName, alreadyPaid: addPaid }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setErrorMsg(data.error || 'Não foi possível incluir o participante.');
        return;
      }
      setFeedback(`${addName.trim()} incluído(a) no bolão${addPaid ? ' como pago' : ''}.`);
      setAddPhone('');
      setAddName('');
      setAddPaid(false);
      await loadOverview(adminToken);
      onPoolMutated();
    } catch {
      setErrorMsg('Erro de conexão ao incluir participante.');
    } finally {
      setAddingParticipant(false);
    }
  }

  async function handleGenerateDesdobramento() {
    if (!adminToken) return;
    setGeneratingDesdobramento(true);
    setErrorMsg(null);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/games/generate-desdobramento', {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}`, 'X-Pool-Id': poolHeader },
      });
      const data = (await res.json()) as { created?: OfficialGame[]; error?: string };
      if (!res.ok) {
        setErrorMsg(data.error || 'Erro ao gerar desdobramento.');
        return;
      }
      setFeedback(`${data.created?.length ?? 0} jogos de desdobramento gerados a partir dos palpites pagos.`);
      await loadOverview(adminToken);
      onPoolMutated();
    } finally {
      setGeneratingDesdobramento(false);
    }
  }

  async function handleTicketPhotosUpload(e: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (files.length === 0 || !adminToken) return;

    setErrorMsg(null);
    setFeedback(null);

    let totalRecognizedGames = 0;
    const failedFiles: string[] = [];

    for (let idx = 0; idx < files.length; idx += 1) {
      const file = files[idx];
      setRecognizingProgress({
        current: idx + 1,
        total: files.length,
        fileName: file.name,
      });

      try {
        const compressedDataUrl = await compressImageToDataUrl(file);

        const res = await fetch('/api/admin/games/recognize-photo', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${adminToken}`, 'X-Pool-Id': poolHeader,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ imageData: compressedDataUrl }),
        });

        const data = (await res.json()) as {
          ticketCode?: string | null;
          games?: number[][];
          error?: string;
        };

        if (!res.ok || !Array.isArray(data.games) || data.games.length === 0) {
          failedFiles.push(`${file.name}: ${data.error || 'nenhum jogo identificado'}`);
          continue;
        }

        const newDrafts: RecognizedDraftGame[] = data.games.map((numbers, gIdx) => ({
          draftId: `${Date.now()}-${idx}-${gIdx}-${Math.random().toString(36).slice(2, 7)}`,
          fileName: file.name,
          numbers: [...numbers].sort((a, b) => a - b),
          ticketCode: data.ticketCode ?? '',
          receiptImageData: compressedDataUrl,
        }));

        totalRecognizedGames += newDrafts.length;
        setRecognizedDrafts((prev) => [...prev, ...newDrafts]);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'erro ao processar imagem';
        failedFiles.push(`${file.name}: ${msg}`);
      }
    }

    setRecognizingProgress(null);

    if (totalRecognizedGames > 0) {
      setFeedback(
        `${totalRecognizedGames} ${totalRecognizedGames === 1 ? 'jogo reconhecido' : 'jogos reconhecidos'}! Confira os números listados abaixo e clique em "Publicar Jogos".`
      );
    }
    if (failedFiles.length > 0) {
      setErrorMsg(failedFiles.join(' · '));
    }
  }

  function toggleDraftNumber(draftId: string, num: number) {
    setRecognizedDrafts((prev) =>
      prev.map((draft) => {
        if (draft.draftId !== draftId) return draft;
        const exists = draft.numbers.includes(num);
        if (exists) {
          return {
            ...draft,
            numbers: draft.numbers.filter((n) => n !== num),
          };
        }
        if (draft.numbers.length >= 15) return draft;
        return {
          ...draft,
          numbers: [...draft.numbers, num].sort((a, b) => a - b),
        };
      })
    );
  }

  function updateDraftTicketCode(draftId: string, ticketCode: string) {
    setRecognizedDrafts((prev) =>
      prev.map((draft) => (draft.draftId === draftId ? { ...draft, ticketCode } : draft))
    );
  }

  function removeDraftGame(draftId: string) {
    setRecognizedDrafts((prev) => prev.filter((d) => d.draftId !== draftId));
    if (editingDraftId === draftId) setEditingDraftId(null);
  }

  async function handlePublishRecognizedGames() {
    if (!adminToken || recognizedDrafts.length === 0) return;

    const invalidIndex = recognizedDrafts.findIndex(
      (d) => d.numbers.length < 6 || d.numbers.length > 15
    );
    if (invalidIndex !== -1) {
      setErrorMsg(
        `O jogo #${invalidIndex + 1} precisa ter entre 6 e 15 dezenas selecionadas antes de publicar.`
      );
      return;
    }

    setPublishingBatch(true);
    setErrorMsg(null);
    setFeedback(null);

    try {
      const res = await fetch('/api/admin/games/batch', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${adminToken}`, 'X-Pool-Id': poolHeader,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          games: recognizedDrafts.map((d) => ({
            numbers: d.numbers,
            ticketCode: d.ticketCode.trim() || null,
            receiptImageData: d.receiptImageData,
          })),
        }),
      });

      const data = (await res.json()) as { created?: OfficialGame[]; error?: string };
      if (!res.ok) {
        setErrorMsg(data.error || 'Erro ao publicar os jogos reconhecidos.');
        return;
      }

      const publishedCount = data.created?.length ?? recognizedDrafts.length;
      setRecognizedDrafts([]);
      setEditingDraftId(null);
      setFeedback(
        `${publishedCount} ${publishedCount === 1 ? 'jogo publicado' : 'jogos publicados'} com sucesso nas abas Jogos e Resultado!`
      );
      await loadOverview(adminToken);
      onPoolMutated();
    } catch {
      setErrorMsg('Erro de conexão ao publicar os jogos.');
    } finally {
      setPublishingBatch(false);
    }
  }

  async function handleManualFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    try {
      const compressed = await compressImageToDataUrl(file);
      setReceiptDataUrl(compressed);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao processar imagem.');
    }
  }

  async function handleAddManualGame(e: FormEvent) {
    e.preventDefault();
    if (!adminToken) return;
    setErrorMsg(null);
    setFeedback(null);

    const parsedNumbers = manualNumbersInput
      .split(/[\s,;.-]+/)
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isInteger(n) && n >= 1 && n <= 60);

    setAddingGame(true);
    try {
      const res = await fetch('/api/admin/games', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${adminToken}`, 'X-Pool-Id': poolHeader,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          numbers: parsedNumbers,
          ticketCode: ticketCodeInput || null,
          receiptImageData: receiptDataUrl,
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setErrorMsg(data.error || 'Erro ao registrar bilhete.');
        return;
      }
      setManualNumbersInput('');
      setTicketCodeInput('');
      setReceiptDataUrl(null);
      setFeedback('Bilhete oficial publicado na lista pública de jogos.');
      await loadOverview(adminToken);
      onPoolMutated();
    } finally {
      setAddingGame(false);
    }
  }

  async function handleDeleteGame(id: number) {
    if (!adminToken) return;
    const res = await fetch(`/api/admin/games/${id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminToken}`, 'X-Pool-Id': poolHeader },
    });
    if (res.ok) {
      await loadOverview(adminToken);
      onPoolMutated();
    }
  }

  function toggleAdminDrawnNumber(num: number) {
    setDrawnSelected((prev) => {
      if (prev.includes(num)) return prev.filter((n) => n !== num);
      if (prev.length >= 6) return prev;
      return [...prev, num].sort((a, b) => a - b);
    });
  }

  async function handleSaveDrawnNumbers(numbersToSave: number[]) {
    if (!adminToken) return;
    setErrorMsg(null);
    setFeedback(null);

    setSavingDrawn(true);
    try {
      const res = await fetch('/api/admin/drawn-numbers', {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${adminToken}`, 'X-Pool-Id': poolHeader,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ numbers: numbersToSave }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setErrorMsg(data.error || 'Erro ao publicar resultado.');
        return;
      }
      setFeedback(
        numbersToSave.length > 0
          ? 'Resultado oficial publicado! Os acertos já aparecem em verde na aba Resultado.'
          : 'Resultado oficial limpo.'
      );
      await loadOverview(adminToken);
      onPoolMutated();
    } finally {
      setSavingDrawn(false);
    }
  }

  async function handleChangePassword(e: FormEvent) {
    e.preventDefault();
    if (!adminToken) return;
    setErrorMsg(null);
    setFeedback(null);
    if (pwdNew !== pwdConfirm) {
      setErrorMsg('A confirmação não confere com a nova senha.');
      return;
    }
    setSavingPwd(true);
    try {
      const res = await fetch('/api/admin/password', {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPasscode: pwdCurrent, newPasscode: pwdNew }),
      });
      const data = (await res.json()) as { error?: string; token?: string };
      if (!res.ok) {
        setErrorMsg(data.error || 'Não foi possível trocar a senha.');
        return;
      }
      // The old password's sessions are now invalid everywhere; this device continues with the new session
      if (data.token) onAdminTokenChange(data.token);
      setPwdCurrent('');
      setPwdNew('');
      setPwdConfirm('');
      setFeedback('Senha alterada. Outros aparelhos que estavam logados no admin foram desconectados.');
    } catch {
      setErrorMsg('Erro de conexão ao trocar a senha.');
    } finally {
      setSavingPwd(false);
    }
  }

  function poolLink(code: string): string {
    return `${window.location.origin}/?b=${encodeURIComponent(code)}`;
  }

  async function handleCopyPoolLink(pool: PoolListItem) {
    try {
      await navigator.clipboard.writeText(poolLink(pool.inviteCode));
      setCopiedPoolLink(pool.id);
      setTimeout(() => setCopiedPoolLink((current) => (current === pool.id ? null : current)), 2000);
    } catch {
      setErrorMsg('Não foi possível copiar. Selecione o link e copie manualmente.');
    }
  }

  async function handleChangeInviteCode(pool: PoolListItem, mode: 'random' | 'custom') {
    if (!adminToken) return;
    let code: string | undefined;
    if (mode === 'custom') {
      const typed = window.prompt(
        `Novo código do link de "${pool.title}" (letras minúsculas, números e hífen). O link antigo deixa de funcionar.`,
        pool.inviteCode
      );
      if (typed === null || typed.trim() === pool.inviteCode) return;
      code = typed.trim();
    } else if (
      !window.confirm(`Gerar um novo link para "${pool.title}"? O link atual deixa de funcionar para novos cadastros.`)
    ) {
      return;
    }
    setErrorMsg(null);
    setFeedback(null);
    const res = await fetch(`/api/admin/pools/${pool.id}/invite-code`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(code ? { code } : {}),
    });
    const data = (await res.json()) as { inviteCode?: string; error?: string };
    if (!res.ok || !data.inviteCode) {
      setErrorMsg(data.error || 'Não foi possível alterar o link.');
      return;
    }
    setFeedback(`Novo link de "${pool.title}": ${poolLink(data.inviteCode)}`);
    await loadOverview(adminToken);
  }

  async function handleMoveParticipant(p: AdminParticipantRow, targetPoolId: number) {
    if (!adminToken || !overview) return;
    const target = overview.pools.find((item) => item.id === targetPoolId);
    if (!target) return;
    const paidNote = p.paymentStatus === 'paid' ? ' O pagamento já feito vai junto.' : ' Um Pix pendente será descartado.';
    if (!window.confirm(`Mover ${p.fullName} para "${target.title}"?${paidNote}`)) return;
    setErrorMsg(null);
    setFeedback(null);
    const res = await fetch(`/api/admin/participants/${encodeURIComponent(p.phone)}/move`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}`, 'X-Pool-Id': poolHeader, 'Content-Type': 'application/json' },
      body: JSON.stringify({ targetPoolId }),
    });
    const data = (await res.json()) as { error?: string };
    if (!res.ok) {
      setErrorMsg(data.error || 'Não foi possível mover o participante.');
      return;
    }
    setFeedback(`${p.fullName} movido(a) para "${target.title}".`);
    await loadOverview(adminToken);
    onPoolMutated();
  }

  function handleSelectPool(poolId: number) {
    if (!adminToken || poolId === selectedPoolId) return;
    setFeedback(null);
    setErrorMsg(null);
    setRecognizedDrafts([]);
    setSelectedPoolId(poolId);
    loadOverview(adminToken, poolId);
  }

  async function handleCreatePool(e: FormEvent) {
    e.preventDefault();
    if (!adminToken) return;
    setCreatingPool(true);
    setErrorMsg(null);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/pools', {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: newTitle,
          participationAmount: Number(newAmount),
          deadlineIso: newDeadline ? new Date(newDeadline).toISOString() : '',
          betStrategySize: Number(newBetSize),
          rulesSummary: newRules,
          makeDefault: newMakeDefault,
        }),
      });
      const data = (await res.json()) as { poolId?: number; error?: string };
      if (!res.ok || !data.poolId) {
        setErrorMsg(data.error || 'Falha ao cadastrar o bolão.');
        return;
      }
      setFeedback(`Bolão "${newTitle.trim()}" cadastrado${newMakeDefault ? ' e definido como padrão' : ''}.`);
      setNewTitle('');
      setNewRules('');
      setNewMakeDefault(false);
      setSelectedPoolId(data.poolId);
      await loadOverview(adminToken, data.poolId);
    } catch {
      setErrorMsg('Erro ao cadastrar o bolão.');
    } finally {
      setCreatingPool(false);
    }
  }

  async function handleSetDefaultPool(poolId: number) {
    if (!adminToken) return;
    setErrorMsg(null);
    setFeedback(null);
    const res = await fetch('/api/admin/pools/default', {
      method: 'PUT',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ poolId }),
    });
    const data = (await res.json()) as { error?: string };
    if (!res.ok) {
      setErrorMsg(data.error || 'Não foi possível definir o bolão padrão.');
      return;
    }
    setFeedback('Bolão padrão atualizado: novos cadastros entram nele.');
    await loadOverview(adminToken);
  }

  async function handleDeletePool(pool: PoolListItem) {
    if (!adminToken) return;
    if (!window.confirm(`Excluir o bolão "${pool.title}"? Esta ação não pode ser desfeita.`)) return;
    setErrorMsg(null);
    setFeedback(null);
    const res = await fetch(`/api/admin/pools/${pool.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    const data = (await res.json()) as { error?: string };
    if (!res.ok) {
      setErrorMsg(data.error || 'Não foi possível excluir o bolão.');
      return;
    }
    setFeedback(`Bolão "${pool.title}" excluído.`);
    const nextPoolId = pool.id === selectedPoolId ? null : selectedPoolId;
    setSelectedPoolId(nextPoolId);
    await loadOverview(adminToken, nextPoolId);
  }

  function handleExportCsv() {
    if (!overview) return;
    const header = ['Nome Completo', 'Celular', 'Cadastrado Em', 'Status Pix', 'Pago Em', 'ID Mercado Pago', 'Pagador Pix', 'Dezenas', 'Alterações dos Números', 'Perguntas no Chat', 'Último Uso do Chat', 'Movido De', 'Movido Em', 'Pago com Pix do Bolão Anterior', 'Fotos'];
    const rows = overview.participants.map((p) => [
      `"${p.fullName.replace(/"/g, '""')}"`,
      p.phone,
      p.createdAt || '',
      p.paymentStatus === 'paid' ? 'Pago' : 'Pendente',
      p.paidAt || '',
      p.mpPaymentId || '',
      `"${(p.mpPayerName || '').replace(/"/g, '""')}"`,
      `"${p.numbers.map(padDezena).join(' ')}"`,
      String(p.numbersEditCount ?? 0),
      String(p.chatQuestionsCount ?? 0),
      p.chatLastAt || '',
      `"${(p.lastMove?.fromPoolTitle || '').replace(/"/g, '""')}"`,
      p.lastMove?.movedAt || '',
      `"${(p.paidWithPixFromPoolTitle || '').replace(/"/g, '""')}"`,
      String(p.photosCount ?? 0),
    ]);
    const csv = [header.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    const slug = overview.config.title
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^A-Za-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .toLowerCase();
    link.download = `${slug || 'bolao'}-participantes.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  async function handleVerifyMercadoPago() {
    if (!adminToken) return;
    setMpChecking(true);
    try {
      const res = await fetch('/api/admin/mercadopago/verify', {
        headers: { Authorization: `Bearer ${adminToken}`, 'X-Pool-Id': poolHeader },
      });
      if (res.ok) {
        const data = (await res.json()) as NonNullable<typeof mpVerifyResult>;
        setMpVerifyResult(data);
      }
    } finally {
      setMpChecking(false);
    }
  }

  async function handleSyncPendingMercadoPago() {
    if (!adminToken) return;
    setErrorMsg(null);
    setFeedback(null);
    setSyncingPending(true);
    try {
      const res = await fetch('/api/admin/mercadopago/sync-pending', {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}`, 'X-Pool-Id': poolHeader },
      });
      const data = (await res.json()) as {
        checkedCount?: number;
        confirmedCount?: number;
        error?: string;
      };
      if (!res.ok) {
        setErrorMsg(data.error || 'Falha ao consultar pagamentos pendentes.');
        return;
      }
      setFeedback(
        data.confirmedCount && data.confirmedCount > 0
          ? `${data.confirmedCount} pagamento(s) Pix confirmado(s) na API do Mercado Pago!`
          : `Conferidos ${data.checkedCount ?? 0} participante(s) pendente(s): nenhum novo pagamento aprovado no momento.`
      );
      await loadOverview(adminToken);
      onPoolMutated();
    } catch {
      setErrorMsg('Erro de rede ao sincronizar pagamentos.');
    } finally {
      setSyncingPending(false);
    }
  }

  async function handleCopyWebhookUrl(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedWebhook(true);
      setTimeout(() => setCopiedWebhook(false), 2500);
    } catch {
      setErrorMsg('Não foi possível copiar a URL automaticamente.');
    }
  }

  async function handleSimulateWebhook(e: FormEvent) {
    e.preventDefault();
    if (!adminToken || !simWebhookPhone) return;
    setErrorMsg(null);
    setFeedback(null);
    setSimulatingWebhook(true);
    try {
      const res = await fetch('/api/admin/mercadopago/simulate-webhook', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${adminToken}`, 'X-Pool-Id': poolHeader,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          phone: simWebhookPhone,
          payerName: simWebhookPayer.trim() || undefined,
        }),
      });
      const data = (await res.json()) as {
        participant?: { displayName?: string };
        alreadyPaid?: boolean;
        error?: string;
      };
      if (!res.ok) {
        setErrorMsg(data.error || 'Falha ao simular webhook.');
        return;
      }
      setFeedback(
        data.alreadyPaid
          ? 'Participante já estava marcado como pago.'
          : `Webhook simulado com sucesso! Pagamento de ${data.participant?.displayName || 'participante'} confirmado e registrada na auditoria.`
      );
      setSimWebhookPhone('');
      setSimWebhookPayer('');
      await loadOverview(adminToken);
      onPoolMutated();
    } catch {
      setErrorMsg('Erro ao simular webhook.');
    } finally {
      setSimulatingWebhook(false);
    }
  }

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="bg-white w-full sm:max-w-4xl rounded-t-3xl sm:rounded-2xl max-h-[92vh] flex flex-col overflow-hidden shadow-xl">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-2.5">
            <LockKeyhole className="w-5 h-5 text-emerald-700" />
            <div>
              <h2 className="font-display text-lg font-bold text-slate-900">
                Área do Organizador
              </h2>
              {adminToken && overview?.organizer && (
                <p className="text-[11px] text-slate-500">
                  {overview.organizer.name} · {formatPhoneDisplay(overview.organizer.phone)}
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar painel do organizador"
            className="w-11 h-11 rounded-xl hover:bg-slate-100 flex items-center justify-center cursor-pointer"
          >
            <X className="w-5 h-5 text-slate-700" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto flex-1">
          {!adminToken ? (
            <form onSubmit={handleAuthSubmit} className="max-w-md mx-auto py-6 space-y-4">
              <div>
                <h3 className="font-display text-xl font-bold text-slate-900">
                  {needsBootstrap ? 'Cadastrar Organizador Principal' : 'Acesso do Organizador'}
                </h3>
                <p className="text-sm text-slate-600 mt-1">
                  {needsBootstrap
                    ? 'Primeiro acesso detectado: cadastre seu telefone, nome completo e senha para proteger a gestão do bolão.'
                    : 'Informe o telefone cadastrado e a senha do organizador para publicar jogos, divulgar o resultado e gerenciar pagamentos.'}
                </p>
              </div>

              <div>
                <label htmlFor="admin-phone" className="block text-sm font-medium text-slate-800 mb-1.5">
                  Telefone celular (com DDD)
                </label>
                <input
                  id="admin-phone"
                  type="tel"
                  inputMode="numeric"
                  autoComplete="tel"
                  required
                  placeholder="(11) 99999-8888"
                  value={adminPhone}
                  onChange={(e) => setAdminPhone(formatPhoneInputMask(e.target.value))}
                  className="w-full h-12 px-4 rounded-xl border border-slate-300 font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>

              {needsBootstrap && (
                <div>
                  <label htmlFor="admin-name" className="block text-sm font-medium text-slate-800 mb-1.5">
                    Nome completo do organizador
                  </label>
                  <input
                    id="admin-name"
                    type="text"
                    autoComplete="name"
                    required
                    minLength={5}
                    placeholder="Ex: Carlos Eduardo Souza"
                    value={adminName}
                    onChange={(e) => setAdminName(e.target.value)}
                    className="w-full h-12 px-4 rounded-xl border border-slate-300 text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
              )}

              <div>
                <label htmlFor="admin-passcode" className="block text-sm font-medium text-slate-800 mb-1.5">
                  {needsBootstrap ? 'Senha de acesso (mínimo 10 caracteres)' : 'Senha do organizador'}
                </label>
                <input
                  id="admin-passcode"
                  type="password"
                  autoComplete={needsBootstrap ? 'new-password' : 'current-password'}
                  required
                  minLength={needsBootstrap ? 10 : 1}
                  value={passcode}
                  onChange={(e) => setPasscode(e.target.value)}
                  className="w-full h-12 px-4 rounded-xl border border-slate-300 text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>

              {authError && (
                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800">
                  {authError}
                </div>
              )}

              <button
                type="submit"
                disabled={authLoading}
                className="w-full h-12 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-semibold text-sm cursor-pointer disabled:opacity-60"
              >
                {authLoading ? 'Validando...' : needsBootstrap ? 'Cadastrar Organizador e Entrar' : 'Entrar no Painel'}
              </button>
            </form>
          ) : !overview ? (
            <div className="py-12 text-center text-sm text-slate-500">Carregando dados do bolão...</div>
          ) : (
            <div className="space-y-5">
              {/* Pool selector: everything in the first tab group refers to this pool */}
              <div className="p-4 rounded-2xl border border-emerald-200 bg-emerald-50/40 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-end gap-3">
                  <div className="flex-1 min-w-0">
                    <label htmlFor="admin-pool-select" className="block text-xs font-medium text-slate-700 mb-1">
                      Bolão selecionado
                    </label>
                    <select
                      id="admin-pool-select"
                      value={selectedPoolId ?? ''}
                      onChange={(e) => handleSelectPool(Number(e.target.value))}
                      className="w-full h-11 px-3 rounded-xl border border-slate-300 bg-white text-sm font-medium text-slate-900"
                    >
                      {overview.pools.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.title}
                          {p.isDefault ? ' (padrão)' : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSection('pools')}
                    className="h-11 px-4 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    Novo bolão
                  </button>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                  <div>
                    <p className="text-slate-500">Cadastrados</p>
                    <p className="font-mono text-base font-semibold text-slate-900 tabular-nums">
                      {overview.summary.kpis.totalParticipants}
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-500">Pagaram o Pix</p>
                    <p className="font-mono text-base font-semibold text-emerald-700 tabular-nums">
                      {overview.summary.kpis.paidCount}
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-500">Total coletado</p>
                    <p className="font-mono text-base font-semibold text-slate-900 tabular-nums">
                      {formatBRL(overview.summary.kpis.totalCollected)}
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-500">Valor · Prazo</p>
                    <p className="font-mono text-xs font-semibold text-slate-900 tabular-nums mt-0.5">
                      {formatBRL(overview.config.participationAmount)} · {formatDateTimeBR(overview.config.deadlineIso)}
                    </p>
                  </div>
                </div>
                {!overview.config.isDefaultPool && (
                  <p className="text-[11px] text-slate-600">
                    Novos cadastros entram no bolão padrão. Este bolão não recebe novos participantes.
                  </p>
                )}
              </div>

              {/* Sub-nav: pool tabs, then generic settings (always available) */}
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-xl">
                    <span className="px-2 text-[10px] font-semibold uppercase tracking-wide text-slate-500">Bolão</span>
                  <button
                    type="button"
                    onClick={() => setSection('participants')}
                    className={`px-3 py-2 text-xs font-medium rounded-lg cursor-pointer flex items-center gap-1.5 ${
                      section === 'participants' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                    }`}
                  >
                    Participantes ({overview.participants.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setSection('transparency')}
                    className={`px-3 py-2 text-xs font-medium rounded-lg cursor-pointer flex items-center gap-1.5 ${
                      section === 'transparency' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                    }`}
                  >
                    <BarChart3 className="w-3.5 h-3.5" />
                    Transparência
                  </button>
                  <button
                    type="button"
                    onClick={() => setSection('games')}
                    className={`px-3 py-2 text-xs font-medium rounded-lg cursor-pointer flex items-center gap-1.5 ${
                      section === 'games' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                    }`}
                  >
                    <Ticket className="w-3.5 h-3.5" />
                    Publicar Jogos ({overview.summary.officialGames.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setSection('config')}
                    className={`px-3 py-2 text-xs font-medium rounded-lg cursor-pointer flex items-center gap-1.5 ${
                      section === 'config' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                    }`}
                  >
                    <Settings className="w-3.5 h-3.5" />
                    Regras do bolão
                  </button>
                  <button
                    type="button"
                    onClick={() => setSection('chat')}
                    className={`px-3 py-2 text-xs font-medium rounded-lg cursor-pointer flex items-center gap-1.5 ${
                      section === 'chat' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                    }`}
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    Chat IA
                  </button>
                  <button
                    type="button"
                    onClick={() => setSection('photos')}
                    className={`px-3 py-2 text-xs font-medium rounded-lg cursor-pointer flex items-center gap-1.5 ${
                      section === 'photos' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                    }`}
                  >
                    <Heart className="w-3.5 h-3.5" />
                    Fotos
                  </button>
                  </div>
                  <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-xl">
                    <span className="px-2 text-[10px] font-semibold uppercase tracking-wide text-slate-500">Gerais</span>
                  <button
                    type="button"
                    onClick={() => setSection('pools')}
                    className={`px-3 py-2 text-xs font-medium rounded-lg cursor-pointer flex items-center gap-1.5 ${
                      section === 'pools' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                    }`}
                  >
                    <Layers className="w-3.5 h-3.5" />
                    Bolões ({overview.pools.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setSection('results')}
                    className={`px-3 py-2 text-xs font-medium rounded-lg cursor-pointer flex items-center gap-1.5 ${
                      section === 'results' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                    }`}
                  >
                    <Trophy className="w-3.5 h-3.5" />
                    Resultado ({drawnSelected.length}/6)
                  </button>
                  <button
                    type="button"
                    onClick={() => setSection('mercadopago')}
                    className={`px-3 py-2 text-xs font-medium rounded-lg cursor-pointer flex items-center gap-1.5 ${
                      section === 'mercadopago' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                    }`}
                  >
                    <ShieldCheck className="w-3.5 h-3.5" />
                    Mercado Pago
                  </button>
                  <button
                    type="button"
                    onClick={() => setSection('access')}
                    className={`px-3 py-2 text-xs font-medium rounded-lg cursor-pointer flex items-center gap-1.5 ${
                      section === 'access' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                    }`}
                  >
                    <KeyRound className="w-3.5 h-3.5" />
                    Trocar senha
                  </button>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleExportCsv}
                  className="h-10 px-3.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  Exportar CSV
                </button>
              </div>

              {feedback && (
                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-900 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-[#00875A] shrink-0" />
                  <span>{feedback}</span>
                </div>
              )}

              {errorMsg && (
                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800">
                  {errorMsg}
                </div>
              )}

              {section === 'participants' && (
                <div className="space-y-4">
                  <form
                    onSubmit={handleAddParticipant}
                    className="p-4 rounded-xl border border-slate-200 bg-slate-50/60 flex flex-col lg:flex-row lg:items-end gap-3"
                  >
                    <div className="flex-1">
                      <label htmlFor="add-name" className="block text-xs font-medium text-slate-700 mb-1">
                        Nome completo
                      </label>
                      <input
                        id="add-name"
                        type="text"
                        required
                        minLength={5}
                        placeholder="Ex: João da Silva"
                        value={addName}
                        onChange={(e) => setAddName(e.target.value)}
                        className="w-full h-11 px-3.5 rounded-xl border border-slate-300 bg-white text-sm"
                      />
                    </div>
                    <div className="lg:w-48">
                      <label htmlFor="add-phone" className="block text-xs font-medium text-slate-700 mb-1">
                        Celular com DDD
                      </label>
                      <input
                        id="add-phone"
                        type="tel"
                        inputMode="numeric"
                        required
                        placeholder="(11) 99999-8888"
                        value={addPhone}
                        onChange={(e) => setAddPhone(formatPhoneInputMask(e.target.value))}
                        className="w-full h-11 px-3.5 rounded-xl border border-slate-300 bg-white text-sm font-mono"
                      />
                    </div>
                    <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer h-11">
                      <input
                        type="checkbox"
                        checked={addPaid}
                        onChange={(e) => setAddPaid(e.target.checked)}
                        className="w-4 h-4"
                      />
                      Já pagou (por fora do Pix)
                    </label>
                    <button
                      type="submit"
                      disabled={addingParticipant}
                      className="h-11 px-5 rounded-xl bg-[#00875A] hover:bg-[#00734C] text-white text-sm font-semibold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                    >
                      <Plus className="w-4 h-4" />
                      {addingParticipant ? 'Incluindo...' : 'Incluir participante'}
                    </button>
                  </form>

                  {(() => {
                    // Who used the "Pergunte ao Bolão" chat the most in this pool (counts only, never the messages)
                    const chatUsers = overview.participants
                      .filter((p) => (p.chatQuestionsCount ?? 0) > 0)
                      .sort((a, b) => b.chatQuestionsCount - a.chatQuestionsCount);
                    const totalQuestions = chatUsers.reduce((sum, p) => sum + p.chatQuestionsCount, 0);
                    return (
                      <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 px-4 py-3 text-xs text-slate-700">
                        <p className="font-semibold text-emerald-800 flex items-center gap-1.5">
                          <MessageCircle className="w-4 h-4" /> Uso do chat "Pergunte ao Bolão"
                        </p>
                        {chatUsers.length === 0 ? (
                          <p className="mt-1 text-slate-500">Ninguém usou o chat neste bolão ainda.</p>
                        ) : (
                          <>
                            <p className="mt-1 text-slate-600">
                              {totalQuestions} {totalQuestions === 1 ? 'pergunta' : 'perguntas'} de {chatUsers.length}{' '}
                              {chatUsers.length === 1 ? 'pessoa' : 'pessoas'}. Quem mais perguntou:
                            </p>
                            <ol className="mt-1.5 flex flex-wrap gap-1.5">
                              {chatUsers.slice(0, 5).map((p, i) => (
                                <li key={p.phone} className="rounded-full bg-white border border-emerald-200 px-2.5 py-1">
                                  {i + 1}º {p.fullName} · <strong>{p.chatQuestionsCount}</strong>
                                </li>
                              ))}
                            </ol>
                          </>
                        )}
                      </div>
                    );
                  })()}

                  <div className="overflow-x-auto border border-slate-200 rounded-xl">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                        <tr>
                          <th className="py-3 px-3.5 font-semibold">Participante</th>
                          <th className="py-3 px-3.5 font-semibold">Celular</th>
                          <th className="py-3 px-3.5 font-semibold whitespace-nowrap">Cadastro</th>
                          <th className="py-3 px-3.5 font-semibold">Pix / Pagador</th>
                          <th className="py-3 px-3.5 font-semibold whitespace-nowrap">Pagamento</th>
                          <th className="py-3 px-3.5 font-semibold">Dezenas</th>
                          <th className="py-3 px-3.5 font-semibold">Chat</th>
                          <th className="py-3 px-3.5 font-semibold text-right">Ação</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {overview.participants.length === 0 ? (
                          <tr>
                            <td colSpan={8} className="py-8 text-center text-slate-500">
                              Nenhum participante inscrito ainda.
                            </td>
                          </tr>
                        ) : (
                          overview.participants.map((p) => (
                            <tr key={p.phone} className="hover:bg-slate-50/70">
                              <td className="py-3 px-3.5 font-medium text-slate-900">
                                <div className="flex items-center gap-2.5">
                                  {adminToken && (
                                    <AdminParticipantPhoto
                                      adminToken={adminToken}
                                      poolHeader={poolHeader}
                                      phone={p.phone}
                                      fullName={p.fullName}
                                      hasPhoto={p.hasPhoto}
                                    />
                                  )}
                                  <div>
                                    <span>{p.fullName}</span>
                                    {(p.photosCount ?? 0) > 0 && (
                                      <button
                                        type="button"
                                        onClick={() => setPhotosOf({ phone: p.phone, fullName: p.fullName })}
                                        className="block mt-0.5 w-fit rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10px] font-medium text-emerald-800 hover:bg-emerald-100 cursor-pointer"
                                        title="Ver as fotos deste participante"
                                      >
                                        📷 {p.photosCount} {p.photosCount === 1 ? 'foto' : 'fotos'}
                                      </button>
                                    )}
                                    {p.lastMove && (
                                      <span className="block mt-0.5 w-fit rounded-full bg-sky-50 border border-sky-200 px-2 py-0.5 text-[10px] font-medium text-sky-800">
                                        Movido de {p.lastMove.fromPoolTitle} em {formatDateTimeBR(p.lastMove.movedAt)}
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </td>
                              <td className="py-3 px-3.5 font-mono text-slate-600 tabular-nums">
                                {formatPhoneDisplay(p.phone)}
                              </td>
                              <td className="py-3 px-3.5 font-mono text-slate-600 tabular-nums whitespace-nowrap">
                                {formatDateTimeBR(p.createdAt)}
                              </td>
                              <td className="py-3 px-3.5">
                                {p.paymentStatus === 'paid' ? (
                                  <div>
                                    <span className="font-semibold text-emerald-700">Pago</span>
                                    <span className="text-slate-400"> · </span>
                                    <span className="text-slate-600">
                                      {p.mpPaymentId?.startsWith('MANUAL-')
                                        ? 'Recebido por fora do Pix'
                                        : p.mpPayerName || 'Confirmado'}
                                    </span>
                                    {p.paidWithPixFromPoolTitle && (
                                      <span className="block mt-0.5 text-[11px] text-sky-800">
                                        Pago com Pix do bolão anterior ({p.paidWithPixFromPoolTitle})
                                      </span>
                                    )}
                                  </div>
                                ) : (
                                  <span className="font-medium text-amber-700">Pendente</span>
                                )}
                              </td>
                              <td className="py-3 px-3.5 font-mono text-slate-600 tabular-nums whitespace-nowrap">
                                {p.paymentStatus === 'paid' ? formatDateTimeBR(p.paidAt) : '—'}
                              </td>
                              <td className="py-3 px-3.5 font-mono text-slate-700 tabular-nums">
                                {p.numbers.length > 0 ? p.numbers.map(padDezena).join(' ') : '—'}
                                {(p.numbersEditCount ?? 0) > 0 && (
                                  <span className="block mt-1 font-sans text-[11px] text-slate-500">
                                    Alterou {p.numbersEditCount} {p.numbersEditCount === 1 ? 'vez' : 'vezes'}
                                  </span>
                                )}
                              </td>
                              <td className="py-3 px-3.5 text-slate-600 whitespace-nowrap">
                                {(p.chatQuestionsCount ?? 0) > 0 ? (
                                  <>
                                    <span className="font-semibold text-slate-800">
                                      {p.chatQuestionsCount} {p.chatQuestionsCount === 1 ? 'pergunta' : 'perguntas'}
                                    </span>
                                    <span className="block mt-0.5 font-mono text-[11px] text-slate-500 tabular-nums">
                                      {formatDateTimeBR(p.chatLastAt)}
                                    </span>
                                  </>
                                ) : (
                                  '—'
                                )}
                              </td>
                              <td className="py-3 px-3.5 text-right">
                                <div className="inline-flex items-center gap-3">
                                  {overview.pools.length > 1 && (
                                    <select
                                      aria-label={`Mover ${p.fullName} para outro bolão`}
                                      value=""
                                      onChange={(e) => {
                                        if (e.target.value) handleMoveParticipant(p, Number(e.target.value));
                                      }}
                                      className="h-8 px-2 rounded-lg border border-slate-300 bg-white text-[11px] text-slate-700 cursor-pointer"
                                    >
                                      <option value="">Mover para…</option>
                                      {overview.pools
                                        .filter((item) => item.id !== selectedPoolId)
                                        .map((item) => (
                                          <option key={item.id} value={item.id}>
                                            {item.title}
                                          </option>
                                        ))}
                                    </select>
                                  )}
                                  {p.paymentStatus === 'pending' && (
                                    <button
                                      type="button"
                                      onClick={() => handleMarkPaidManually(p)}
                                      className="text-emerald-700 hover:text-emerald-900 font-medium inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                                    >
                                      <Check className="w-3.5 h-3.5" />
                                      Marcar como pago
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => handleRemoveParticipant(p)}
                                    className="text-red-600 hover:text-red-800 font-medium inline-flex items-center gap-1 cursor-pointer"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                    Remover
                                  </button>
                                </div>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>

                  {overview.events.length > 0 && (
                    <div className="pt-2 space-y-2">
                      <h4 className="text-xs font-semibold text-slate-700">
                        Últimos Webhooks de Pagamento Verificados
                      </h4>
                      <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl bg-slate-50/60">
                        {overview.events.slice(0, 5).map((ev) => (
                          <div key={ev.id} className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                            <span className="font-mono text-slate-700">
                              ID {ev.mpPaymentId} · Ref {formatPhoneDisplay(ev.externalReference)}
                            </span>
                            <span
                              className={`font-mono font-semibold tabular-nums ${
                                ev.status === 'underpaid_previous_pool' ? 'text-amber-700' : 'text-emerald-700'
                              }`}
                            >
                              {formatBRL(ev.amount)} ·{' '}
                              {ev.rawSource.startsWith('sandbox')
                                ? 'Simulação'
                                : ev.status === 'underpaid_previous_pool'
                                  ? 'Pix do bolão anterior com valor menor que o do bolão atual (resolver manualmente)'
                                  : ev.rawSource === 'mercadopago_webhook_previous_pool'
                                    ? 'Mercado Pago · Pix do bolão anterior'
                                    : 'Mercado Pago'}{' '}
                              · {formatDateTimeBR(ev.createdAt)}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {section === 'transparency' && (
                <>
                  {adminToken && (
                    <PaymentRosterAdmin
                      adminToken={adminToken}
                      poolHeader={poolHeader}
                      enabled={overview.config.showPaymentRoster}
                      onChanged={(message) => {
                        setFeedback(message);
                        loadOverview(adminToken);
                      }}
                    />
                  )}
                  {adminToken && (
                    <NumberRankingAdmin
                      adminToken={adminToken}
                      poolHeader={poolHeader}
                      published={overview.numberRanking ?? null}
                      frequencies={overview.summary.numberFrequencies}
                      onChanged={(message) => {
                        setFeedback(message);
                        loadOverview(adminToken);
                      }}
                    />
                  )}
                  <TransparencyTab summary={overview.summary} />
                </>
              )}

              {section === 'chat' && adminToken && (
                <ChatSettingsAdmin
                  adminToken={adminToken}
                  poolHeader={poolHeader}
                  poolTitle={overview.config.title}
                  settings={overview.chatSettings ?? { maxQuestions: 50, windowHours: 12, openQuestions: false, dailyCap: 1000 }}
                  chatConfigured={overview.chatConfigured ?? false}
                  questionsToday={overview.chatQuestionsToday ?? 0}
                  onChanged={(message) => {
                    setFeedback(message);
                    loadOverview(adminToken);
                  }}
                />
              )}

              {section === 'photos' && adminToken && (
                <PhotoSettingsAdmin
                  adminToken={adminToken}
                  poolHeader={poolHeader}
                  poolTitle={overview.config.title}
                  settings={overview.photoSettings ?? { enabled: true, wallEnabled: false, maxPerPerson: 10, totalCap: 1000 }}
                  usage={overview.photoUsage ?? { total: 0, bytes: 0 }}
                  poolPhotos={overview.participants.reduce((sum, p) => sum + (p.photosCount ?? 0), 0)}
                  onChanged={(message) => {
                    setFeedback(message);
                    loadOverview(adminToken);
                  }}
                />
              )}

              {photosOf && adminToken && (
                <AdminDreamPhotos
                  adminToken={adminToken}
                  poolHeader={poolHeader}
                  phone={photosOf.phone}
                  fullName={photosOf.fullName}
                  onClose={() => setPhotosOf(null)}
                  onRemoved={(message) => {
                    setFeedback(message);
                    loadOverview(adminToken);
                  }}
                />
              )}

              {section === 'access' && adminToken && (
                <SecuritySettingsAdmin
                  adminToken={adminToken}
                  sseMaxPerIp={overview.sseMaxPerIp ?? 10}
                  onChanged={(message) => {
                    setFeedback(message);
                    loadOverview(adminToken);
                  }}
                />
              )}

              {section === 'access' && (
                <form onSubmit={handleChangePassword} className="max-w-md space-y-4">
                  <div>
                    <h4 className="text-sm font-bold text-slate-900">Trocar senha do administrador</h4>
                    <p className="text-xs text-slate-600 mt-0.5">
                      Vale para todos os bolões. O telefone de acesso continua o mesmo.
                    </p>
                  </div>
                  <div>
                    <label htmlFor="pwd-current" className="block text-xs font-medium text-slate-700 mb-1">
                      Senha atual
                    </label>
                    <input
                      id="pwd-current"
                      type="password"
                      autoComplete="current-password"
                      required
                      value={pwdCurrent}
                      onChange={(e) => setPwdCurrent(e.target.value)}
                      className="w-full h-11 px-3.5 rounded-xl border border-slate-300 text-sm"
                    />
                  </div>
                  <div>
                    <label htmlFor="pwd-new" className="block text-xs font-medium text-slate-700 mb-1">
                      Nova senha (10 a 64 caracteres)
                    </label>
                    <input
                      id="pwd-new"
                      type="password"
                      autoComplete="new-password"
                      required
                      minLength={10}
                      maxLength={64}
                      value={pwdNew}
                      onChange={(e) => setPwdNew(e.target.value)}
                      className="w-full h-11 px-3.5 rounded-xl border border-slate-300 text-sm"
                    />
                  </div>
                  <div>
                    <label htmlFor="pwd-confirm" className="block text-xs font-medium text-slate-700 mb-1">
                      Confirmar nova senha
                    </label>
                    <input
                      id="pwd-confirm"
                      type="password"
                      autoComplete="new-password"
                      required
                      minLength={10}
                      maxLength={64}
                      value={pwdConfirm}
                      onChange={(e) => setPwdConfirm(e.target.value)}
                      className="w-full h-11 px-3.5 rounded-xl border border-slate-300 text-sm"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={savingPwd}
                    className="h-11 px-6 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold cursor-pointer disabled:opacity-60"
                  >
                    {savingPwd ? 'Salvando...' : 'Trocar senha'}
                  </button>
                </form>
              )}

              {section === 'pools' && (
                <div className="space-y-6">
                  <div className="overflow-x-auto border border-slate-200 rounded-xl">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                        <tr>
                          <th className="py-3 px-3.5 font-semibold">Bolão</th>
                          <th className="py-3 px-3.5 font-semibold">Valor</th>
                          <th className="py-3 px-3.5 font-semibold">Cadastrados / Pagos</th>
                          <th className="py-3 px-3.5 font-semibold">Coletado</th>
                          <th className="py-3 px-3.5 font-semibold text-right">Ação</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {overview.pools.map((p) => (
                          <tr key={p.id} className={p.id === selectedPoolId ? 'bg-emerald-50/50' : 'hover:bg-slate-50/70'}>
                            <td className="py-3 px-3.5 font-medium text-slate-900">
                              <span>{p.title}</span>
                              {p.isDefault && (
                                <span className="ml-2 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-emerald-100 text-emerald-800 text-[10px] font-semibold">
                                  <Star className="w-3 h-3" />
                                  Padrão
                                </span>
                              )}
                              {p.inviteCode && (
                                <div className="mt-1.5 space-y-1">
                                  <p className="font-mono text-[11px] text-slate-600 break-all select-all">
                                    {poolLink(p.inviteCode)}
                                  </p>
                                  <div className="flex flex-wrap items-center gap-3 text-[11px] font-medium">
                                    <button
                                      type="button"
                                      onClick={() => handleCopyPoolLink(p)}
                                      className="inline-flex items-center gap-1 text-emerald-700 hover:text-emerald-900 cursor-pointer"
                                    >
                                      {copiedPoolLink === p.id ? (
                                        <Check className="w-3 h-3" />
                                      ) : (
                                        <Copy className="w-3 h-3" />
                                      )}
                                      {copiedPoolLink === p.id ? 'Copiado!' : 'Copiar link'}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleChangeInviteCode(p, 'custom')}
                                      className="text-slate-600 hover:text-slate-900 cursor-pointer"
                                    >
                                      Editar código
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleChangeInviteCode(p, 'random')}
                                      className="text-slate-600 hover:text-slate-900 cursor-pointer"
                                    >
                                      Gerar novo link
                                    </button>
                                  </div>
                                </div>
                              )}
                            </td>
                            <td className="py-3 px-3.5 font-mono tabular-nums">{formatBRL(p.participationAmount)}</td>
                            <td className="py-3 px-3.5 font-mono tabular-nums">
                              {p.totalParticipants} / <span className="text-emerald-700">{p.paidCount}</span>
                            </td>
                            <td className="py-3 px-3.5 font-mono tabular-nums">{formatBRL(p.totalCollected)}</td>
                            <td className="py-3 px-3.5 text-right">
                              <div className="inline-flex items-center gap-3">
                                {p.id !== selectedPoolId && (
                                  <button
                                    type="button"
                                    onClick={() => handleSelectPool(p.id)}
                                    className="text-slate-700 hover:text-slate-900 font-medium cursor-pointer"
                                  >
                                    Abrir
                                  </button>
                                )}
                                {!p.isDefault && (
                                  <button
                                    type="button"
                                    onClick={() => handleSetDefaultPool(p.id)}
                                    className="text-emerald-700 hover:text-emerald-900 font-medium cursor-pointer"
                                  >
                                    Tornar padrão
                                  </button>
                                )}
                                {!p.isDefault && p.totalParticipants === 0 && p.officialGamesCount === 0 && (
                                  <button
                                    type="button"
                                    onClick={() => handleDeletePool(p)}
                                    className="text-red-600 hover:text-red-800 font-medium inline-flex items-center gap-1 cursor-pointer"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                    Excluir
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <p className="text-[11px] text-slate-500">
                    Envie a cada grupo o link do seu bolão: quem se cadastra pelo link entra direto nele. Quem abrir o
                    site sem link entra no bolão padrão. Quem já está cadastrado continua no seu bolão.
                  </p>

                  <form onSubmit={handleCreatePool} className="p-4 sm:p-5 rounded-2xl border border-slate-200 space-y-4">
                    <h4 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                      <Plus className="w-4 h-4" />
                      Cadastrar novo bolão
                    </h4>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label htmlFor="new-pool-title" className="block text-xs font-medium text-slate-700 mb-1">
                          Nome do bolão
                        </label>
                        <input
                          id="new-pool-title"
                          type="text"
                          required
                          minLength={3}
                          maxLength={80}
                          placeholder="Ex: Bolão da Família"
                          value={newTitle}
                          onChange={(e) => setNewTitle(e.target.value)}
                          className="w-full h-11 px-3.5 rounded-xl border border-slate-300 text-sm"
                        />
                      </div>
                      <div>
                        <label htmlFor="new-pool-deadline" className="block text-xs font-medium text-slate-700 mb-1">
                          Prazo limite (pagamento e números)
                        </label>
                        <input
                          id="new-pool-deadline"
                          type="datetime-local"
                          required
                          value={newDeadline}
                          onChange={(e) => setNewDeadline(e.target.value)}
                          className="w-full h-11 px-3.5 rounded-xl border border-slate-300 text-sm font-mono"
                        />
                      </div>
                      <div>
                        <label htmlFor="new-pool-amount" className="block text-xs font-medium text-slate-700 mb-1">
                          Valor da participação (R$)
                        </label>
                        <input
                          id="new-pool-amount"
                          type="number"
                          step="0.01"
                          min="1"
                          required
                          value={newAmount}
                          onChange={(e) => setNewAmount(e.target.value)}
                          className="w-full h-11 px-3.5 rounded-xl border border-slate-300 text-sm font-mono"
                        />
                      </div>
                      <div>
                        <label htmlFor="new-pool-betsize" className="block text-xs font-medium text-slate-700 mb-1">
                          Dezenas por volante
                        </label>
                        <select
                          id="new-pool-betsize"
                          value={newBetSize}
                          onChange={(e) => setNewBetSize(e.target.value)}
                          className="w-full h-11 px-3 rounded-xl border border-slate-300 text-sm bg-white"
                        >
                          {[6, 7, 8, 9, 10].map((n) => (
                            <option key={n} value={n}>
                              {n} dezenas
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                    <div>
                      <label htmlFor="new-pool-rules" className="block text-xs font-medium text-slate-700 mb-1">
                        Regras do bolão
                      </label>
                      <textarea
                        id="new-pool-rules"
                        required
                        minLength={10}
                        rows={3}
                        value={newRules}
                        onChange={(e) => setNewRules(e.target.value)}
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
                      />
                    </div>
                    <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={newMakeDefault}
                        onChange={(e) => setNewMakeDefault(e.target.checked)}
                        className="w-4 h-4"
                      />
                      Definir como bolão padrão (novos cadastros entram neste bolão)
                    </label>
                    <button
                      type="submit"
                      disabled={creatingPool}
                      className="h-11 px-6 rounded-xl bg-[#00875A] hover:bg-[#00734C] text-white text-sm font-semibold cursor-pointer disabled:opacity-60"
                    >
                      {creatingPool ? 'Cadastrando...' : 'Cadastrar bolão'}
                    </button>
                  </form>
                </div>
              )}

              {section === 'games' && (
                <div className="space-y-6">
                  {/* Primary: Photo Upload + Automatic Game & Number Recognition */}
                  <div className="p-4 sm:p-5 rounded-2xl border border-emerald-200 bg-emerald-50/40 space-y-4">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <h4 className="text-sm font-bold text-slate-900">
                          Enviar Fotos dos Jogos (Leitura Automática)
                        </h4>
                        <p className="text-xs text-slate-600 mt-0.5">
                          Envie uma ou mais fotos dos comprovantes da Caixa ou volantes. O sistema lê automaticamente cada jogo e lista os números selecionados para você conferir e publicar.
                        </p>
                      </div>

                      <label
                        className={`h-11 px-4 rounded-xl bg-[#00875A] hover:bg-[#00734C] text-white text-xs font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer ${
                          recognizingProgress ? 'opacity-60 pointer-events-none' : ''
                        }`}
                      >
                        {recognizingProgress ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Camera className="w-4 h-4" />
                        )}
                        <span>
                          {recognizingProgress
                            ? `Lendo foto ${recognizingProgress.current}/${recognizingProgress.total}...`
                            : 'Enviar Fotos dos Jogos'}
                        </span>
                        <input
                          type="file"
                          multiple
                          accept="image/jpeg,image/png,image/webp"
                          onChange={handleTicketPhotosUpload}
                          disabled={Boolean(recognizingProgress)}
                          className="hidden"
                        />
                      </label>
                    </div>

                    {recognizingProgress && (
                      <div className="p-3 rounded-xl bg-white border border-emerald-200 flex items-center gap-2.5 text-xs text-slate-700">
                        <Loader2 className="w-4 h-4 text-[#00875A] animate-spin shrink-0" />
                        <span>
                          Reconhecendo os jogos e dezenas de{' '}
                          <strong className="font-semibold">{recognizingProgress.fileName}</strong>...
                        </span>
                      </div>
                    )}

                    {recognizedDrafts.length > 0 && (
                      <div className="space-y-3 pt-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-xs font-semibold text-slate-800">
                            Jogos reconhecidos para conferência ({recognizedDrafts.length})
                          </p>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setRecognizedDrafts([]);
                                setEditingDraftId(null);
                              }}
                              disabled={publishingBatch}
                              className="h-9 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer"
                            >
                              Limpar lista
                            </button>
                            <button
                              type="button"
                              onClick={handlePublishRecognizedGames}
                              disabled={publishingBatch || Boolean(recognizingProgress)}
                              className="h-9 px-4 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                            >
                              {publishingBatch ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <CheckCircle2 className="w-3.5 h-3.5" />
                              )}
                              <span>
                                {publishingBatch
                                  ? 'Publicando...'
                                  : `Publicar ${recognizedDrafts.length} ${
                                      recognizedDrafts.length === 1 ? 'Jogo' : 'Jogos'
                                    }`}
                              </span>
                            </button>
                          </div>
                        </div>

                        <div className="space-y-2.5">
                          {recognizedDrafts.map((draft, idx) => {
                            const isEditing = editingDraftId === draft.draftId;
                            return (
                              <div
                                key={draft.draftId}
                                className="p-3.5 rounded-xl bg-white border border-slate-200 space-y-3"
                              >
                                <div className="flex items-start justify-between gap-3">
                                  <div className="flex items-start gap-3 min-w-0">
                                    <img
                                      src={draft.receiptImageData}
                                      alt={`Miniatura de ${draft.fileName}`}
                                      className="w-12 h-12 rounded-lg object-cover border border-slate-200 shrink-0"
                                    />
                                    <div className="min-w-0 space-y-1.5">
                                      <div className="flex flex-wrap items-center gap-2">
                                        <span className="font-display text-sm font-bold text-slate-900">
                                          Jogo {String(idx + 1).padStart(2, '0')}
                                        </span>
                                        <span className="text-xs text-slate-500 tabular-nums">
                                          · {draft.numbers.length} dezenas · {draft.fileName}
                                        </span>
                                      </div>

                                      <div className="flex flex-wrap items-center gap-1.5">
                                        {draft.numbers.map((n) => (
                                          <span
                                            key={n}
                                            className="w-8 h-8 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-900 font-mono text-xs font-bold tabular-nums flex items-center justify-center"
                                          >
                                            {padDezena(n)}
                                          </span>
                                        ))}
                                      </div>

                                      <div className="flex items-center gap-2 pt-0.5">
                                        <input
                                          type="text"
                                          placeholder="Código do bilhete (opcional)"
                                          value={draft.ticketCode}
                                          onChange={(e) => updateDraftTicketCode(draft.draftId, e.target.value)}
                                          className="h-8 px-2.5 rounded-lg border border-slate-200 font-mono text-[11px] text-slate-700 w-52 max-w-full"
                                        />
                                      </div>
                                    </div>
                                  </div>

                                  <div className="flex items-center gap-1 shrink-0">
                                    <button
                                      type="button"
                                      onClick={() => setEditingDraftId(isEditing ? null : draft.draftId)}
                                      className="h-9 px-2.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 inline-flex items-center gap-1 cursor-pointer"
                                    >
                                      <Pencil className="w-3.5 h-3.5" />
                                      <span className="hidden sm:inline">
                                        {isEditing ? 'Fechar' : 'Editar'}
                                      </span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => removeDraftGame(draft.draftId)}
                                      aria-label="Remover jogo reconhecido"
                                      className="w-9 h-9 rounded-lg text-red-600 hover:bg-red-50 flex items-center justify-center cursor-pointer"
                                    >
                                      <Trash2 className="w-4 h-4" />
                                    </button>
                                  </div>
                                </div>

                                {isEditing && (
                                  <div className="pt-2 border-t border-slate-100 space-y-2">
                                    <p className="text-[11px] text-slate-500">
                                      Toque nas dezenas para corrigir ({draft.numbers.length}/15 selecionadas, mínimo 6):
                                    </p>
                                    <div className="grid grid-cols-6 sm:grid-cols-10 gap-1">
                                      {Array.from({ length: 60 }, (_, i) => {
                                        const n = i + 1;
                                        const active = draft.numbers.includes(n);
                                        return (
                                          <button
                                            key={n}
                                            type="button"
                                            onClick={() => toggleDraftNumber(draft.draftId, n)}
                                            className={`min-h-[32px] rounded-md font-mono text-xs font-semibold tabular-nums cursor-pointer ${
                                              active
                                                ? 'bg-[#00875A] text-white'
                                                : 'bg-slate-50 border border-slate-200 text-slate-700 hover:bg-slate-100'
                                            }`}
                                          >
                                            {padDezena(n)}
                                          </button>
                                        );
                                      })}
                                    </div>
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Secondary: Manual fallback & Desdobramento */}
                  <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div>
                      <p className="text-sm font-semibold text-slate-900">
                        Fechamento Automático (Desdobramento)
                      </p>
                      <p className="text-xs text-slate-600 mt-0.5">
                        Arrecadado: {formatBRL(overview.summary.kpis.totalCollected)} · Sugestão:{' '}
                        {overview.summary.kpis.estimatedGamesCount} jogos de {overview.config.betStrategySize} dezenas.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={handleGenerateDesdobramento}
                      disabled={generatingDesdobramento}
                      className="h-11 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
                    >
                      <Sparkles className="w-4 h-4" />
                      <span>
                        {generatingDesdobramento ? 'Gerando...' : 'Gerar Jogos das Mais Votadas'}
                      </span>
                    </button>
                  </div>

                  <form onSubmit={handleAddManualGame} className="p-4 rounded-xl border border-slate-200 space-y-4">
                    <h4 className="text-sm font-semibold text-slate-900">
                      Ou Digitar Bilhete Manualmente
                    </h4>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Dezenas jogadas (separadas por espaço ou vírgula)
                        </label>
                        <input
                          type="text"
                          required
                          placeholder="Ex: 04 12 23 35 44 51 58"
                          value={manualNumbersInput}
                          onChange={(e) => setManualNumbersInput(e.target.value)}
                          className="w-full h-11 px-3.5 rounded-xl border border-slate-300 font-mono text-sm"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Código / Controle do bilhete (opcional)
                        </label>
                        <input
                          type="text"
                          placeholder="Ex: 4091-8821-CX"
                          value={ticketCodeInput}
                          onChange={(e) => setTicketCodeInput(e.target.value)}
                          className="w-full h-11 px-3.5 rounded-xl border border-slate-300 font-mono text-sm"
                        />
                      </div>
                    </div>

                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <label className="inline-flex items-center gap-2 h-11 px-4 rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 text-xs font-medium text-slate-800 cursor-pointer">
                        <Upload className="w-4 h-4" />
                        <span>{receiptDataUrl ? 'Foto anexada (trocar)' : 'Anexar foto do bilhete (JPG/PNG)'}</span>
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          onChange={handleManualFileChange}
                          className="hidden"
                        />
                      </label>

                      <button
                        type="submit"
                        disabled={addingGame}
                        className="h-11 px-5 rounded-xl bg-[#00875A] hover:bg-[#00734C] text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                      >
                        <Plus className="w-4 h-4" />
                        <span>{addingGame ? 'Publicando...' : 'Publicar Bilhete'}</span>
                      </button>
                    </div>
                  </form>

                  {/* Published games list */}
                  <div className="space-y-2">
                    <h4 className="text-xs font-semibold text-slate-700">
                      Jogos já publicados no bolão ({overview.summary.officialGames.length})
                    </h4>
                    <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl">
                      {overview.summary.officialGames.length === 0 ? (
                        <p className="p-6 text-center text-xs text-slate-500">
                          Nenhum jogo publicado ainda.
                        </p>
                      ) : (
                        overview.summary.officialGames.map((g, idx) => (
                          <div key={g.id} className="p-3.5 flex items-center justify-between gap-3">
                            <div className="space-y-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-xs font-semibold text-slate-800 mr-1">
                                  Jogo {String(overview.summary.officialGames.length - idx).padStart(2, '0')}
                                </span>
                                {g.numbers.map((n) => (
                                  <span
                                    key={n}
                                    className="px-2 py-0.5 rounded-full bg-slate-100 font-mono text-xs font-semibold text-slate-800 tabular-nums"
                                  >
                                    {padDezena(n)}
                                  </span>
                                ))}
                              </div>
                              <p className="text-[11px] text-slate-500">
                                {g.status === 'registered' ? 'Oficial Caixa' : 'Desdobramento gerado'}
                                {g.ticketCode ? ` · ${g.ticketCode}` : ''}
                                {g.receiptImageData ? ' · Com foto anexada' : ''}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleDeleteGame(g.id)}
                              aria-label="Excluir jogo"
                              className="p-2 text-red-600 hover:bg-red-50 rounded-lg cursor-pointer shrink-0"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </div>
              )}

              {section === 'results' && (
                <div className="space-y-5">
                  <div className="p-4 sm:p-5 rounded-2xl border border-emerald-200 bg-emerald-50/40 space-y-5">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <h4 className="text-base font-bold text-slate-900">
                          Publicar Números Sorteados ({drawnSelected.length}/6)
                        </h4>
                        <p className="text-xs text-slate-600 mt-0.5">
                          Selecione as 6 dezenas oficiais da Mega da Virada. Ao publicar, todos os participantes passam a ver os acertos destacados em verde na aba Resultado.
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        {drawnSelected.length > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              setDrawnSelected([]);
                              handleSaveDrawnNumbers([]);
                            }}
                            disabled={savingDrawn}
                            className="h-10 px-3.5 rounded-xl border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                          >
                            Limpar
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleSaveDrawnNumbers(drawnSelected)}
                          disabled={savingDrawn}
                          className="h-10 px-5 rounded-xl bg-[#00875A] hover:bg-[#00734C] text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
                        >
                          {savingDrawn ? 'Publicando...' : 'Publicar Resultado'}
                        </button>
                      </div>
                    </div>

                    {/* Selected 6 slots preview */}
                    <div className="flex flex-wrap items-center justify-between gap-4 p-3.5 rounded-xl bg-white border border-emerald-100">
                      <div className="flex flex-wrap items-center gap-2">
                        {Array.from({ length: 6 }, (_, idx) => {
                          const val = drawnSelected[idx];
                          return val !== undefined ? (
                            <span
                              key={idx}
                              className="w-11 h-11 rounded-full bg-[#00875A] text-white font-mono text-base font-bold tabular-nums flex items-center justify-center"
                            >
                              {padDezena(val)}
                            </span>
                          ) : (
                            <span
                              key={idx}
                              className="w-11 h-11 rounded-full border-2 border-dashed border-slate-300 bg-slate-50 text-slate-400 font-mono text-xs flex items-center justify-center"
                            >
                              --
                            </span>
                          );
                        })}
                      </div>

                      {drawnSelected.length > 0 && (
                        <div className="text-xs text-slate-600">
                          Maior acerto nos jogos publicados:{' '}
                          <strong className="font-mono text-emerald-700">
                            {drawnPreviewStats.bestHits}{' '}
                            {drawnPreviewStats.bestHits === 1 ? 'dezena' : 'dezenas'}
                          </strong>
                          {drawnPreviewStats.senaCount > 0 && ` · ${drawnPreviewStats.senaCount} Sena`}
                          {drawnPreviewStats.quinaCount > 0 && ` · ${drawnPreviewStats.quinaCount} Quina`}
                          {drawnPreviewStats.quadraCount > 0 && ` · ${drawnPreviewStats.quadraCount} Quadra`}
                        </div>
                      )}
                    </div>

                    <div className="grid grid-cols-6 sm:grid-cols-10 gap-1.5">
                      {Array.from({ length: 60 }, (_, idx) => {
                        const n = idx + 1;
                        const active = drawnSelected.includes(n);
                        return (
                          <button
                            key={n}
                            type="button"
                            onClick={() => toggleAdminDrawnNumber(n)}
                            className={`min-h-[40px] rounded-lg font-mono text-xs font-semibold tabular-nums cursor-pointer transition-colors ${
                              active
                                ? 'bg-[#00875A] text-white ring-2 ring-emerald-300'
                                : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
                            }`}
                          >
                            {padDezena(n)}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}

              {section === 'config' && (
                <form onSubmit={handleSaveConfig} className="space-y-4">
                  {adminToken && overview && (
                    <PoolCoverEditor
                      adminToken={adminToken}
                      poolHeader={poolHeader}
                      coverUrl={overview.coverUrl ?? null}
                      onChanged={() => {
                        setFeedback('Capa do bolão atualizada.');
                        loadOverview(adminToken);
                      }}
                    />
                  )}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Nome do Bolão
                      </label>
                      <input
                        type="text"
                        required
                        value={cfgTitle}
                        onChange={(e) => setCfgTitle(e.target.value)}
                        className="w-full h-11 px-3.5 rounded-xl border border-slate-300 text-sm"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Prazo limite (corte de pagamento e números)
                      </label>
                      <input
                        type="datetime-local"
                        required
                        value={cfgDeadline}
                        onChange={(e) => setCfgDeadline(e.target.value)}
                        className="w-full h-11 px-3.5 rounded-xl border border-slate-300 text-sm font-mono"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Valor da participação (R$)
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min="1"
                        required
                        value={cfgAmount}
                        onChange={(e) => setCfgAmount(e.target.value)}
                        className="w-full h-11 px-3.5 rounded-xl border border-slate-300 text-sm font-mono"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Estratégia de aposta coletiva
                      </label>
                      <select
                        value={cfgBetSize}
                        onChange={(e) => setCfgBetSize(e.target.value)}
                        className="w-full h-11 px-3.5 rounded-xl border border-slate-300 text-sm bg-white"
                      >
                        <option value="6">Volantes de 6 dezenas (R$ 5,00/jogo)</option>
                        <option value="7">Volantes de 7 dezenas (R$ 35,00/jogo)</option>
                        <option value="8">Volantes de 8 dezenas (R$ 140,00/jogo)</option>
                        <option value="9">Volantes de 9 dezenas (R$ 420,00/jogo)</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Regras e governança exibidas no início
                    </label>
                    <textarea
                      rows={3}
                      required
                      value={cfgRules}
                      onChange={(e) => setCfgRules(e.target.value)}
                      className="w-full p-3.5 rounded-xl border border-slate-300 text-sm"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={savingCfg}
                    className="h-11 px-6 rounded-xl bg-[#00875A] hover:bg-[#00734C] text-white text-sm font-semibold cursor-pointer disabled:opacity-60"
                  >
                    {savingCfg ? 'Salvando...' : 'Salvar regras deste bolão'}
                  </button>
                </form>
              )}

              {section === 'mercadopago' && (
                <div className="space-y-5">
                  <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <p className="text-sm font-semibold text-slate-900">
                          Status da Integração (Pix Transparente)
                        </p>
                        <p className="text-xs text-slate-600 mt-0.5">
                          {overview.config.mercadoPagoConfigured
                            ? 'Access Token detectado no servidor. Cobranças Pix reais ativas direto no app.'
                            : 'Modo Simulação ativo: teste todo o fluxo antes de inserir MERCADO_PAGO_ACCESS_TOKEN em Settings → Secrets.'}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {overview.config.mercadoPagoConfigured && (
                          <button
                            type="button"
                            onClick={handleSyncPendingMercadoPago}
                            disabled={syncingPending}
                            className="h-10 px-4 rounded-xl bg-[#00875A] hover:bg-[#00734C] text-white text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-60"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>{syncingPending ? 'Conferindo...' : 'Sincronizar Pix Pendentes'}</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={handleVerifyMercadoPago}
                          disabled={mpChecking}
                          className="h-10 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-60"
                        >
                          <RefreshCw className={`w-3.5 h-3.5 ${mpChecking ? 'animate-spin' : ''}`} />
                          <span>{mpChecking ? 'Testando...' : 'Testar Conexão API'}</span>
                        </button>
                      </div>
                    </div>

                    {mpVerifyResult && (
                      <div
                        className={`p-3 rounded-xl text-xs border ${
                          mpVerifyResult.connected
                            ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                            : 'bg-amber-50 border-amber-200 text-amber-900'
                        }`}
                      >
                        {mpVerifyResult.connected ? (
                          <span>
                            Conectado com sucesso à conta{' '}
                            <strong className="font-semibold">
                              {mpVerifyResult.nickname || mpVerifyResult.accountId}
                            </strong>{' '}
                            (Site {mpVerifyResult.siteId || 'MLB'}).
                          </span>
                        ) : (
                          <span>{mpVerifyResult.error}</span>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Guidance: Webhook optional + Pix Transparente */}
                  <div className="p-4 rounded-xl border border-emerald-200 bg-emerald-50/40 space-y-2.5">
                    <h4 className="text-sm font-semibold text-slate-900">
                      Funciona mesmo sem cadastrar Webhook no painel
                    </h4>
                    <ul className="text-xs text-slate-700 space-y-1.5 leading-relaxed list-disc pl-4">
                      <li>
                        <strong>Baixa automática sem webhook:</strong> sempre que o participante gera o Pix, o app acompanha o pagamento diretamente na API do Mercado Pago a cada poucos segundos (e ao clicar em <em>Atualizar status</em> ou <em>Sincronizar Pix Pendentes</em>), identificando quem pagou pelo celular em <code className="font-mono">external_reference</code> e pelo nome bancário.
                      </li>
                      <li>
                        <strong>URLs de retorno (<code className="font-mono">back_urls</code>):</strong> não são necessárias porque o Pix é exibido direto nesta tela.
                      </li>
                      <li>
                        <strong>Chave necessária em Settings → Secrets:</strong> basta configurar <code className="font-mono">MERCADO_PAGO_ACCESS_TOKEN</code> para começar a criar e receber pagamentos Pix reais.
                      </li>
                    </ul>
                  </div>

                  <div className="p-4 rounded-xl border border-slate-200 space-y-3">
                    <div>
                      <h4 className="text-sm font-semibold text-slate-900">
                        URL de Notificação (Webhook — Opcional)
                      </h4>
                      <p className="text-xs text-slate-600 mt-0.5">
                        Se quiser usar webhook depois no painel Mercado Pago Developers, cadastre esta URL (eventos <code className="font-mono">payment</code> ou <code className="font-mono">order</code>). Caso não consiga configurar agora, o pagamento e a identificação funcionam normalmente sem ela.
                      </p>
                    </div>

                    <div className="flex flex-col sm:flex-row gap-2">
                      <div className="flex-1 px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 font-mono text-xs text-slate-800 break-all">
                        {overview.webhookUrl || `${window.location.origin}/api/webhooks/mercadopago`}
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          handleCopyWebhookUrl(
                            overview.webhookUrl || `${window.location.origin}/api/webhooks/mercadopago`
                          )
                        }
                        className="h-10 px-4 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        {copiedWebhook ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5" />}
                        <span>{copiedWebhook ? 'Copiado' : 'Copiar URL'}</span>
                      </button>
                    </div>

                    <p className="text-xs text-slate-500">
                      Assinatura secreta (<code className="font-mono">MERCADO_PAGO_WEBHOOK_SECRET</code>):{' '}
                      <strong className="text-slate-700">
                        {overview.webhookSecretConfigured ? 'Configurada e validando x-signature' : 'Opcional (não configurada)'}
                      </strong>
                    </p>
                  </div>

                  {!overview.config.mercadoPagoConfigured && (
                    <form onSubmit={handleSimulateWebhook} className="p-4 rounded-xl border border-amber-200 bg-amber-50/50 space-y-3">
                      <div className="flex items-start gap-2.5">
                        <FlaskConical className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                        <div>
                          <h4 className="text-sm font-semibold text-slate-900">
                            Simulador de Webhook (Pré-Chaves)
                          </h4>
                          <p className="text-xs text-slate-600 mt-0.5">
                            Simule a chegada de uma notificação Pix do Mercado Pago para um participante pendente e valide a baixa automática antes de colocar seu Access Token real.
                          </p>
                        </div>
                      </div>

                      {overview.participants.filter((p) => p.paymentStatus === 'pending').length === 0 ? (
                        <p className="text-xs text-slate-500">
                          Nenhum participante com pagamento pendente no momento.
                        </p>
                      ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                          <div>
                            <label className="block text-xs font-medium text-slate-700 mb-1">
                              Participante pendente
                            </label>
                            <select
                              required
                              value={simWebhookPhone}
                              onChange={(e) => setSimWebhookPhone(e.target.value)}
                              className="w-full h-11 px-3 rounded-xl border border-slate-300 bg-white text-xs text-slate-900"
                            >
                              <option value="">Selecione...</option>
                              {overview.participants
                                .filter((p) => p.paymentStatus === 'pending')
                                .map((p) => (
                                  <option key={p.phone} value={p.phone}>
                                    {p.fullName} ({formatPhoneDisplay(p.phone)})
                                  </option>
                                ))}
                            </select>
                          </div>

                          <div>
                            <label className="block text-xs font-medium text-slate-700 mb-1">
                              Nome do pagador no banco (opcional)
                            </label>
                            <input
                              type="text"
                              placeholder="Padrão: nome do cadastro"
                              value={simWebhookPayer}
                              onChange={(e) => setSimWebhookPayer(e.target.value)}
                              className="w-full h-11 px-3 rounded-xl border border-slate-300 bg-white text-xs text-slate-900"
                            />
                          </div>

                          <button
                            type="submit"
                            disabled={simulatingWebhook || !simWebhookPhone}
                            className="h-11 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>{simulatingWebhook ? 'Disparando...' : 'Disparar Webhook Simulado'}</span>
                          </button>
                        </div>
                      )}
                    </form>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
