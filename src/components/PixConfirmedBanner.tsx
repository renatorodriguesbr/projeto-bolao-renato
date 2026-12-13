import { CheckCircle2, X } from 'lucide-react';
import { useEffect, useState } from 'react';

interface PixConfirmedBannerProps {
  /** Called after the banner finished hiding (auto or by the close button) */
  onClose: () => void;
  durationMs?: number;
}

const EXIT_MS = 300;

/** Green floating notice shown when the participant's Pix is recognized; hides by itself after a few seconds. */
export function PixConfirmedBanner({ onClose, durationMs = 5000 }: PixConfirmedBannerProps) {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const enter = window.requestAnimationFrame(() => setVisible(true));
    const hide = window.setTimeout(() => setVisible(false), durationMs);
    return () => {
      window.cancelAnimationFrame(enter);
      window.clearTimeout(hide);
    };
  }, [durationMs]);

  // After the exit animation, remove the banner
  useEffect(() => {
    if (visible) return;
    const timer = window.setTimeout(onClose, EXIT_MS);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  return (
    <div className="pointer-events-none fixed inset-x-0 top-3 z-[70] flex justify-center px-3">
      <div
        role="status"
        aria-live="polite"
        className={`pointer-events-auto flex w-full max-w-md items-start gap-3 rounded-2xl bg-[#00875A] px-4 py-3 text-white shadow-xl shadow-emerald-900/25 transition-all duration-300 ${
          visible ? 'translate-y-0 opacity-100' : '-translate-y-4 opacity-0'
        }`}
      >
        <CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0" />
        <div className="flex-1">
          <p className="font-semibold leading-tight">Pix reconhecido!</p>
          <p className="mt-0.5 text-sm leading-snug text-emerald-50">
            Acesso liberado para participar do bolão e sugerir números.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setVisible(false)}
          className="-mr-1 rounded-full p-1 hover:bg-white/15 cursor-pointer"
          aria-label="Fechar aviso"
        >
          <X className="h-5 w-5" />
        </button>
      </div>
    </div>
  );
}
