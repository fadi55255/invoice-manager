/**
 * FormControls.jsx — Shared form & layout pieces following the UI design system
 * (docs: inputs 40px / radius 8px, cards radius 12px, purple primary, red destructive).
 * Used by the company settings, users and profile pages.
 * Class-name helpers (inputs, buttons) live in utils/formStyles.js.
 */
import { useEffect } from 'react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';

/* ------------------------------------------------------------------ */
/*  Components                                                         */
/* ------------------------------------------------------------------ */

export function FieldError({ message, className = 'mt-1.5' }) {
  if (!message) return null;
  return (
    <p className={`${className} flex items-center gap-1 text-[12px] text-[#E57373]`} role="alert">
      <AlertCircle size={12} className="shrink-0" />
      <span>{message}</span>
    </p>
  );
}

/** Label above the input, then the error (or helper text) below it. */
export function Field({ id, label, required, error, helper, className = '', children }) {
  return (
    <div className={className}>
      <label htmlFor={id} className="block text-[13px] font-medium text-[#171717] mb-1.5">
        {label}
        {required && <span className="text-[#E57373]"> *</span>}
      </label>
      {children}
      {error ? (
        <FieldError message={error} />
      ) : (
        helper && <p className="mt-1.5 text-[12px] text-[#6B7280]">{helper}</p>
      )}
    </div>
  );
}

/** White card with an optional title bar. */
export function Card({ title, description, actions, children, bodyClassName = 'p-6' }) {
  return (
    <section className="bg-white border border-[#E5E7EB] rounded-[12px] shadow-[0_1px_3px_rgba(0,0,0,0.05)]">
      {title && (
        <div className="px-6 pt-5 pb-4 border-b border-[#E5E7EB] flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-[18px] font-semibold text-[#171717]">{title}</h2>
            {description && <p className="mt-0.5 text-[13px] text-[#6B7280]">{description}</p>}
          </div>
          {actions}
        </div>
      )}
      <div className={bodyClassName}>{children}</div>
    </section>
  );
}

const NOTICE_STYLES = {
  success: { box: 'bg-[#3C9F91]/10 border-[#3C9F91]/40 text-[#2B7A6F]', icon: CheckCircle2 },
  error: { box: 'bg-[#E57373]/10 border-[#E57373] text-[#B91C1C]', icon: AlertCircle },
  info: { box: 'bg-[#EDECFC] border-[#EDECFC] text-[#4B3FD1]', icon: Info },
};

/** Success / error / info banner. `notice` = { type, message } or null. */
export function Notice({ notice, onClose, className = '' }) {
  if (!notice) return null;
  const style = NOTICE_STYLES[notice.type] || NOTICE_STYLES.info;
  const Icon = style.icon;
  return (
    <div
      role={notice.type === 'error' ? 'alert' : 'status'}
      className={`flex items-start gap-2.5 px-4 py-3 rounded-[8px] border text-[13px] ${style.box} ${className}`}
    >
      <Icon size={16} className="mt-0.5 shrink-0" />
      <span className="flex-1">{notice.message}</span>
      {onClose && (
        <button
          type="button"
          onClick={onClose}
          aria-label="Fermer"
          className="shrink-0 p-0.5 rounded-[6px] hover:bg-black/5"
        >
          <X size={14} />
        </button>
      )}
    </div>
  );
}

/** Centered dialog. Closes with Escape or the close button. */
export function Modal({ title, description, onClose, children, footer, maxWidth = 'max-w-[480px]' }) {
  useEffect(() => {
    const onKey = (event) => {
      if (event.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/35">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="modal-title"
        className={`w-full ${maxWidth} max-h-[calc(100dvh-32px)] overflow-y-auto bg-white rounded-[12px] border border-[#E5E7EB] shadow-xl`}
      >
        <div className="flex items-start justify-between gap-4 px-6 pt-5 pb-4 border-b border-[#E5E7EB]">
          <div>
            <h2 id="modal-title" className="text-[18px] font-semibold text-[#171717]">{title}</h2>
            {description && <p className="mt-0.5 text-[13px] text-[#6B7280]">{description}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer"
            className="p-1 rounded-[8px] text-[#6B7280] hover:bg-[#F5F5F7] hover:text-[#171717]"
          >
            <X size={18} />
          </button>
        </div>
        <div className="px-6 py-5">{children}</div>
        {footer && (
          <div className="px-6 py-4 border-t border-[#E5E7EB] flex flex-col-reverse sm:flex-row sm:justify-end gap-2.5">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}
