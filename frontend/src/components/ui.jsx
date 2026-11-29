import { createContext, useCallback, useContext, useState } from 'react';
import { Link } from 'react-router-dom';
import Icon from './Icon.jsx';

export function Brand({ suffix }) {
  return (
    <Link to="/" className="brand" aria-label="Accueil Tekken Côte d'Ivoire">
      <img src="/brand/logo.webp" alt="Tekken Côte d'Ivoire" className="brand-logo" width="90" height="42" />
      {suffix && (
        <div className="brandname">
          <span style={{ marginTop: 0 }}>{suffix}</span>
        </div>
      )}
    </Link>
  );
}

/** Photo de profil, ou initiales si aucune photo. */
export function Avatar({ src, name = '', className = '', style }) {
  const initials =
    String(name)
      .replace(/[^\p{L}\p{N} ]/gu, ' ')
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((w) => w[0])
      .join('')
      .toUpperCase() || '?';
  if (src) return <img src={src} alt="" className={`avatar ${className}`} style={style} />;
  return (
    <span className={`avatar ${className}`} style={style} aria-hidden="true">
      {initials}
    </span>
  );
}

export function Pill({ tone = 'grey', children }) {
  return <span className={`pill ${tone}`}>{children}</span>;
}

export function StatusPill({ map, value }) {
  const s = map[value] || { label: value, tone: 'grey' };
  return <Pill tone={s.tone}>{s.label}</Pill>;
}

export const DemoBadge = ({ show = true }) => (show ? <span className="demo-badge" title="Donnée fictive de démonstration">Démo</span> : null);

export function Loading({ label = 'Chargement…' }) {
  return (
    <div className="state" role="status" aria-live="polite">
      <div className="spinner" />
      {label}
    </div>
  );
}

export function ErrorBox({ error, onRetry }) {
  if (!error) return null;
  return (
    <div className="alert error" role="alert">
      <div className="between">
        <span>{error.message || String(error)}</span>
        {onRetry && (
          <button className="btn btn-sm btn-ghost" onClick={onRetry}>
            Réessayer
          </button>
        )}
      </div>
    </div>
  );
}

export function Empty({ title, children, action }) {
  return (
    <div className="state">
      <strong>{title}</strong>
      {children}
      {action && <div style={{ marginTop: 14 }}>{action}</div>}
    </div>
  );
}

export function BackLink({ to, label }) {
  return (
    <Link to={to} className="backline">
      <span className="backcircle">
        <Icon name="chevronLeft" size={14} />
      </span>
      {label}
    </Link>
  );
}

export function Field({ label, error, help, children, id, className }) {
  return (
    <div className={`field ${className || ''}`}>
      {label && <label htmlFor={id}>{label}</label>}
      {children}
      {help && !error && <span className="field-help">{help}</span>}
      {error && (
        <span className="field-error" id={`${id}-err`} role="alert">
          {error}
        </span>
      )}
    </div>
  );
}

/** Champ mot de passe avec un bouton « œil » pour afficher / masquer la saisie. */
export function PasswordInput({ className = 'input', ...props }) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="pw-wrap">
      <input {...props} className={className} type={visible ? 'text' : 'password'} autoCapitalize="none" spellCheck={false} />
      <button
        type="button"
        className="pw-toggle"
        onClick={() => setVisible((v) => !v)}
        aria-label={visible ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
        aria-pressed={visible}
        title={visible ? 'Masquer' : 'Afficher'}
        tabIndex={0}
      >
        <Icon name={visible ? 'eyeOff' : 'eye'} size={18} />
      </button>
    </div>
  );
}

export function Switch({ label, help, checked, onChange, disabled }) {
  return (
    <label className="switch">
      <span>
        <span style={{ display: 'block', fontWeight: 600, fontSize: 14 }}>{label}</span>
        {help && <span className="small">{help}</span>}
      </span>
      <input type="checkbox" role="switch" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}

export function Modal({ title, onClose, children }) {
  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={title}>
        <div className="between" style={{ marginBottom: 12 }}>
          <h2 className="h3" style={{ margin: 0 }}>
            {title}
          </h2>
          <button className="circlebtn" onClick={onClose} aria-label="Fermer">
            <Icon name="x" size={16} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

// ---------- Toasts ----------
const ToastCtx = createContext(() => {});
export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const push = useCallback((message, type = 'success') => {
    const id = Math.random();
    setToasts((t) => [...t, { id, message, type }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4500);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toast-wrap" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast ${t.type}`} role={t.type === 'error' ? 'alert' : 'status'}>
            {t.message}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}
export const useToast = () => useContext(ToastCtx);

/** Pagination simple : « ‹ Précédent · Page 2 / 5 · Suivant › » (rien s'il n'y a qu'une page). */
export function Pagination({ page, pages, onChange, label = 'Pagination' }) {
  if (pages <= 1) return null;
  const go = (p) => {
    onChange(Math.min(pages, Math.max(1, p)));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  return (
    <nav className="pager" aria-label={label}>
      <button type="button" className="btn btn-sm btn-ghost" onClick={() => go(page - 1)} disabled={page <= 1}>
        ‹ Précédent
      </button>
      <span className="small" aria-live="polite">
        Page <b>{page}</b> / {pages}
      </span>
      <button type="button" className="btn btn-sm btn-ghost" onClick={() => go(page + 1)} disabled={page >= pages}>
        Suivant ›
      </button>
    </nav>
  );
}
