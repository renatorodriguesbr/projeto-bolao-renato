import { Hourglass, Loader2, MessageCircle, Send, Sparkles, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

interface ChatMessage {
  role: 'user' | 'model';
  text: string;
}

interface ChatPanelProps {
  token: string;
  /** Changing pool (or logging out) starts a new conversation */
  poolId: number;
  firstName: string;
}

const SUGGESTIONS = [
  'Quantos participantes tem o bolão?',
  'Quais números eu enviei?',
  'Quais são os números mais sugeridos?',
  'Como está o tempo em São Paulo?',
  'Qual o meu nome mesmo?',
  'Qual o valor do premio previsto?',
  'Ideias para usar a sua cota após vencimento?',
];

const MAX_SENT_TURNS = 10;

interface ChatQuota {
  limit: number;
  windowHours: number;
  remaining: number;
  resetAt: string | null;
}

function formatReset(iso: string): string {
  return new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).format(
    new Date(iso)
  );
}

/**
 * "Pergunte ao Bolão": floating button + chat window.
 * The conversation lives only in this browser tab (nothing is saved on the server).
 */
export function ChatPanel({ token, poolId, firstName }: ChatPanelProps) {
  const [enabled, setEnabled] = useState(false);
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [openQuestions, setOpenQuestions] = useState(false);
  const [quota, setQuota] = useState<ChatQuota | null>(null);
  /** Friendly notice when the participant used all questions of the period */
  const [limitNotice, setLimitNotice] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);

  // Shows the button only when the organizer activated the assistant (Gemini key configured)
  useEffect(() => {
    let alive = true;
    fetch('/api/me/chat/status', { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: ({ enabled?: boolean; openQuestions?: boolean } & Partial<ChatQuota>) | null) => {
        if (!alive) return;
        setEnabled(Boolean(data?.enabled));
        setOpenQuestions(Boolean(data?.openQuestions));
        if (data && typeof data.limit === 'number') {
          setQuota({
            limit: data.limit,
            windowHours: data.windowHours ?? 12,
            remaining: data.remaining ?? data.limit,
            resetAt: data.resetAt ?? null,
          });
        }
      })
      .catch(() => alive && setEnabled(false));
    return () => {
      alive = false;
    };
  }, [token, poolId, open]);

  // New pool or new login: start a fresh conversation
  useEffect(() => {
    setMessages([]);
    setError(null);
    setInput('');
    setLimitNotice(null);
  }, [poolId, token]);

  // While the allowance is used up the chat is locked; it unlocks by itself when the period ends
  const blocked = quota !== null && quota.remaining <= 0 && quota.resetAt !== null && Date.parse(quota.resetAt) > Date.now();
  useEffect(() => {
    if (!blocked || !quota?.resetAt) return;
    const ms = Math.min(Date.parse(quota.resetAt) - Date.now() + 1000, 2 ** 31 - 1);
    const timer = window.setTimeout(() => {
      setQuota((prev) => (prev ? { ...prev, remaining: prev.limit, resetAt: null } : prev));
      setLimitNotice(null);
    }, ms);
    return () => window.clearTimeout(timer);
  }, [blocked, quota?.resetAt]);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages, sending, open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  async function send(raw: string) {
    const text = raw.trim().slice(0, 500);
    if (!text || sending || blocked) return;
    const next: ChatMessage[] = [...messages, { role: 'user', text }];
    setMessages(next);
    setInput('');
    setError(null);
    setSending(true);
    try {
      const res = await fetch('/api/me/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ messages: next.slice(-MAX_SENT_TURNS) }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        reply?: string;
        error?: string;
        limitReached?: boolean;
        remaining?: number;
        resetAt?: string | null;
      };
      if (typeof data.remaining === 'number') {
        setQuota((prev) => (prev ? { ...prev, remaining: data.remaining!, resetAt: data.resetAt ?? prev.resetAt } : prev));
      }
      if (res.ok && data.reply) {
        setMessages((prev) => [...prev, { role: 'model', text: data.reply! }]);
      } else if (data.limitReached) {
        // Not an error: a friendly notice; the question goes back to the input box so it is not lost
        setMessages((prev) => prev.slice(0, -1));
        setInput(text);
        setLimitNotice(data.error || 'Você atingiu o limite de perguntas deste período. Volte mais tarde!');
      } else {
        setError(data.error || 'Não foi possível responder agora. Tente novamente.');
      }
    } catch {
      setError('Sem conexão. Verifique a internet e tente novamente.');
    } finally {
      setSending(false);
    }
  }

  const asked = new Set(messages.filter((m) => m.role === 'user').map((m) => m.text));
  const suggestionsToShow = [
    ...SUGGESTIONS.filter((q) => !asked.has(q)),
    ...SUGGESTIONS.filter((q) => asked.has(q)),
  ];

  if (!enabled) return null;

  return (
    <>
      {!open && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="fixed right-4 bottom-[84px] lg:bottom-6 lg:right-6 z-40 flex items-center gap-2 rounded-full bg-[#00875A] text-white pl-3.5 pr-4 py-3 shadow-lg shadow-emerald-900/20 hover:bg-[#007a51] active:scale-95 transition cursor-pointer"
          aria-label="Abrir o chat Pergunte ao Bolão"
        >
          <MessageCircle className="w-5 h-5" />
          <span className="text-sm font-semibold">Pergunte ao Bolão</span>
        </button>
      )}

      {open && (
        <div
          className="fixed inset-0 z-[60] bg-slate-900/30 lg:bg-transparent lg:pointer-events-none"
          onClick={() => setOpen(false)}
        >
          <section
            role="dialog"
            aria-label="Pergunte ao Bolão"
            onClick={(e) => e.stopPropagation()}
            className="pointer-events-auto absolute inset-x-0 bottom-0 top-12 lg:top-auto lg:left-auto lg:right-6 lg:bottom-6 lg:w-[380px] lg:h-[560px] flex flex-col bg-white rounded-t-2xl lg:rounded-2xl shadow-2xl border border-slate-200 overflow-hidden"
          >
            <header className="flex items-center gap-2 px-4 py-3 bg-[#00875A] text-white">
              <Sparkles className="w-5 h-5" />
              <div className="flex-1 min-w-0">
                <p className="font-semibold leading-tight">Pergunte ao Bolão</p>
                <p className="text-[11px] text-emerald-100 leading-tight">Assistente com IA · respostas podem conter erros</p>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="p-1.5 rounded-full hover:bg-white/15 cursor-pointer"
                aria-label="Fechar chat"
              >
                <X className="w-5 h-5" />
              </button>
            </header>

            <div ref={listRef} className="flex-1 overflow-y-auto px-3 py-3 space-y-2 bg-slate-50">
              <div className="max-w-[85%] rounded-2xl rounded-tl-sm bg-white border border-slate-200 px-3 py-2 text-sm text-slate-700">
                Oi, {firstName}! Posso responder sobre o seu bolão, os seus números, os números mais sugeridos e a
                previsão do tempo{openQuestions ? ', e também tirar dúvidas do dia a dia' : ''}. O que você quer saber?
              </div>


              {messages.map((m, i) => (
                <div key={i} className={m.role === 'user' ? 'flex justify-end' : 'flex'}>
                  <div
                    className={`max-w-[85%] whitespace-pre-wrap break-words rounded-2xl px-3 py-2 text-sm ${
                      m.role === 'user'
                        ? 'rounded-tr-sm bg-[#00875A] text-white'
                        : 'rounded-tl-sm bg-white border border-slate-200 text-slate-700'
                    }`}
                  >
                    {m.text}
                  </div>
                </div>
              ))}

              {/* Suggestions at the start and again after every answer (already asked ones go to the end) */}
              {!sending && !blocked && !limitNotice && (messages.length === 0 || messages[messages.length - 1].role === 'model') && (
                <div className="flex flex-wrap gap-2 pt-1">
                  {suggestionsToShow.map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => send(s)}
                      className="text-xs rounded-full border border-emerald-300 bg-emerald-50 text-emerald-800 px-3 py-1.5 hover:bg-emerald-100 cursor-pointer"
                    >
                      {s}
                    </button>
                  ))}
                </div>
              )}

              {sending && (
                <div className="flex items-center gap-2 text-xs text-slate-500 px-1">
                  <Loader2 className="w-4 h-4 animate-spin" /> Pensando...
                </div>
              )}
              {error && <p className="text-xs text-red-600 px-1">{error}</p>}
              {(limitNotice || blocked) && (
                <div className="flex gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-900">
                  <Hourglass className="w-4 h-4 shrink-0 mt-0.5" />
                  <p>
                    {limitNotice ||
                      `Você já usou as suas ${quota?.limit} perguntas deste período. Novas perguntas serão liberadas em ${
                        quota?.resetAt ? formatReset(quota.resetAt) : 'breve'
                      }. Obrigado por usar o Pergunte ao Bolão!`}
                  </p>
                </div>
              )}
            </div>

            <form
              className="flex items-end gap-2 border-t border-slate-200 p-2 pb-safe bg-white"
              onSubmit={(e) => {
                e.preventDefault();
                void send(input);
              }}
            >
              <textarea
                value={input}
                onChange={(e) => setInput(e.target.value.slice(0, 500))}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void send(input);
                  }
                }}
                rows={1}
                disabled={blocked}
                placeholder={blocked ? 'Limite de perguntas atingido' : 'Digite sua pergunta...'}
                className="flex-1 resize-none rounded-xl border border-slate-300 px-3 py-2 text-base lg:text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500 max-h-28"
              />
              <button
                type="submit"
                disabled={sending || blocked || !input.trim()}
                className="rounded-xl bg-[#00875A] text-white p-2.5 disabled:opacity-40 cursor-pointer"
                aria-label="Enviar pergunta"
              >
                <Send className="w-5 h-5" />
              </button>
            </form>
            <p className="text-[10px] text-slate-400 text-center pb-1.5 bg-white">
              {quota && !blocked
                ? `Restam ${quota.remaining} de ${quota.limit} perguntas (renova a cada ${quota.windowHours}h). `
                : ''}
              A conversa não fica salva. Não envie dados pessoais.
            </p>
          </section>
        </div>
      )}
    </>
  );
}
