import { Loader2, MessageCircle } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';

export interface ChatSettingsValue {
  maxQuestions: number;
  windowHours: number;
  openQuestions: boolean;
  dailyCap: number;
}

interface ChatSettingsAdminProps {
  adminToken: string;
  poolHeader: string;
  poolTitle: string;
  settings: ChatSettingsValue;
  chatConfigured: boolean;
  questionsToday: number;
  onChanged: (message: string) => void;
}

const QUESTION_PRESETS = [10, 20, 30, 50];
const HOUR_PRESETS = [6, 12, 24];
const DAILY_PRESETS = [300, 500, 1000, 2000];

function Presets({
  values,
  current,
  suffix,
  onPick,
}: {
  values: number[];
  current: string;
  suffix: string;
  onPick: (v: number) => void;
}) {
  return (
    <div className="flex flex-wrap gap-1.5 mt-1.5">
      {values.map((v) => (
        <button
          key={v}
          type="button"
          onClick={() => onPick(v)}
          className={`px-2.5 py-1 rounded-full text-[11px] border cursor-pointer ${
            current === String(v)
              ? 'bg-[#00875A] border-[#00875A] text-white'
              : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
          }`}
        >
          {v} {suffix}
        </button>
      ))}
    </div>
  );
}

/** Admin: limits and scope of the "Pergunte ao Bolão" chat (per pool, plus a daily cap for the whole app). */
export function ChatSettingsAdmin({
  adminToken,
  poolHeader,
  poolTitle,
  settings,
  chatConfigured,
  questionsToday,
  onChanged,
}: ChatSettingsAdminProps) {
  const [maxQuestions, setMaxQuestions] = useState(String(settings.maxQuestions));
  const [windowHours, setWindowHours] = useState(String(settings.windowHours));
  const [dailyCap, setDailyCap] = useState(String(settings.dailyCap));
  const [openQuestions, setOpenQuestions] = useState(settings.openQuestions);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setMaxQuestions(String(settings.maxQuestions));
    setWindowHours(String(settings.windowHours));
    setDailyCap(String(settings.dailyCap));
    setOpenQuestions(settings.openQuestions);
  }, [settings.maxQuestions, settings.windowHours, settings.dailyCap, settings.openQuestions]);

  const q = Number(maxQuestions);
  const h = Number(windowHours);
  const perDay = Number.isFinite(q) && h > 0 ? Math.round((q * 24) / h) : 0;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const body = { maxQuestions: Number(maxQuestions), windowHours: Number(windowHours), dailyCap: Number(dailyCap), openQuestions };
    if (!Number.isInteger(body.maxQuestions) || body.maxQuestions < 1 || body.maxQuestions > 200) {
      setError('Perguntas por pessoa: um número inteiro de 1 a 200.');
      return;
    }
    if (!Number.isInteger(body.windowHours) || body.windowHours < 1 || body.windowHours > 72) {
      setError('Período: um número inteiro de 1 a 72 horas.');
      return;
    }
    if (!Number.isInteger(body.dailyCap) || body.dailyCap < 10 || body.dailyCap > 10000) {
      setError('Limite diário do app: um número inteiro de 10 a 10000.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/admin/chat-settings', {
        method: 'PUT',
        headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json', 'X-Pool-Id': poolHeader },
        body: JSON.stringify(body),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(data.error || 'Não foi possível salvar.');
        return;
      }
      onChanged(
        `Chat salvo para "${poolTitle}": ${body.maxQuestions} perguntas a cada ${body.windowHours}h por pessoa` +
          `${body.openQuestions ? ', perguntas livres ligadas' : ', só dúvidas do bolão'}.`
      );
    } catch {
      setError('Erro de conexão ao salvar.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="max-w-xl rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-5">
      <div className="flex items-start gap-3">
        <MessageCircle className="w-5 h-5 text-[#00875A] shrink-0 mt-0.5" />
        <div>
          <h4 className="text-sm font-bold text-slate-900">Chat "Pergunte ao Bolão"</h4>
          <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
            Controle de uso e de gastos com a IA. Os limites por pessoa e as perguntas livres valem para o bolão{' '}
            <strong>{poolTitle}</strong>; o limite diário vale para o app inteiro.
          </p>
          {!chatConfigured && (
            <p className="mt-2 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
              O chat está desligado: a chave GEMINI_API_KEY não está configurada no servidor.
            </p>
          )}
        </div>
      </div>

      <div className="grid sm:grid-cols-2 gap-4">
        <div>
          <label htmlFor="chat-max" className="block text-xs font-medium text-slate-700 mb-1">
            Perguntas por pessoa
          </label>
          <input
            id="chat-max"
            type="number"
            min={1}
            max={200}
            required
            value={maxQuestions}
            onChange={(e) => setMaxQuestions(e.target.value)}
            className="w-full h-11 px-3.5 rounded-xl border border-slate-300 text-sm"
          />
          <Presets values={QUESTION_PRESETS} current={maxQuestions} suffix="" onPick={(v) => setMaxQuestions(String(v))} />
        </div>
        <div>
          <label htmlFor="chat-hours" className="block text-xs font-medium text-slate-700 mb-1">
            A cada quantas horas (período)
          </label>
          <input
            id="chat-hours"
            type="number"
            min={1}
            max={72}
            required
            value={windowHours}
            onChange={(e) => setWindowHours(e.target.value)}
            className="w-full h-11 px-3.5 rounded-xl border border-slate-300 text-sm"
          />
          <Presets values={HOUR_PRESETS} current={windowHours} suffix="h" onPick={(v) => setWindowHours(String(v))} />
        </div>
      </div>
      <p className="text-[11px] text-slate-500 -mt-2">
        Sugestão: 30 perguntas a cada 12 horas. Com o valor atual, cada pessoa pode fazer até cerca de{' '}
        <strong>{perDay}</strong> perguntas por dia. O período começa na primeira pergunta.
      </p>

      <label className="flex items-start gap-3 rounded-xl border border-slate-200 p-3 cursor-pointer">
        <input
          type="checkbox"
          checked={openQuestions}
          onChange={(e) => setOpenQuestions(e.target.checked)}
          className="mt-0.5 w-4 h-4 accent-[#00875A]"
        />
        <span className="text-xs text-slate-700 leading-relaxed">
          <strong className="text-slate-900">Permitir perguntas livres</strong> (curiosidades, dicas, receitas, ideias).
          Desligado: a IA responde só dúvidas do bolão. Mesmo ligado, ela recusa política, saúde, investimentos, apostas e
          conteúdo impróprio, e nunca mostra dados de outros participantes.
        </span>
      </label>

      <div>
        <label htmlFor="chat-daily" className="block text-xs font-medium text-slate-700 mb-1">
          Limite diário do app inteiro (todos os bolões)
        </label>
        <input
          id="chat-daily"
          type="number"
          min={10}
          max={10000}
          required
          value={dailyCap}
          onChange={(e) => setDailyCap(e.target.value)}
          className="w-full sm:w-1/2 h-11 px-3.5 rounded-xl border border-slate-300 text-sm"
        />
        <Presets values={DAILY_PRESETS} current={dailyCap} suffix="" onPick={(v) => setDailyCap(String(v))} />
        <p className="text-[11px] text-slate-500 mt-1.5">
          Trava de segurança contra gastos. Hoje: <strong>{questionsToday}</strong> perguntas respondidas. Custo
          aproximado: 1.000 perguntas ≈ US$ 1.
        </p>
      </div>

      {error && (
        <div role="alert" className="p-3 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800">
          {error}
        </div>
      )}
      <button
        type="submit"
        disabled={busy}
        className="h-11 px-5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold cursor-pointer disabled:opacity-60 flex items-center gap-2"
      >
        {busy && <Loader2 className="w-4 h-4 animate-spin" />}
        Salvar configurações do chat
      </button>
    </form>
  );
}
