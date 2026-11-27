import { useEffect, useRef, useState } from 'react';

/** Saisie d'un code à 6 chiffres (une case par chiffre, collage accepté, saisie auto SMS/e-mail). */
export default function OtpInput({ value, onChange, onComplete, disabled, invalid }) {
  const refs = useRef([]);
  const digits = Array.from({ length: 6 }, (_, i) => value[i] || '');

  useEffect(() => {
    refs.current[0]?.focus();
  }, []);

  const setAt = (i, d) => {
    const arr = [...digits];
    arr[i] = d;
    const v = arr.join('').slice(0, 6);
    onChange(v);
    if (v.length === 6 && !arr.includes('')) onComplete?.(v);
  };

  const onInput = (i, e) => {
    const raw = e.target.value.replace(/\D/g, '');
    if (!raw) return setAt(i, '');
    if (raw.length > 1) {
      // collage ou saisie automatique de tout le code
      const v = raw.slice(0, 6);
      onChange(v);
      refs.current[Math.min(v.length, 5)]?.focus();
      if (v.length === 6) onComplete?.(v);
      return;
    }
    setAt(i, raw);
    if (i < 5) refs.current[i + 1]?.focus();
  };

  const onKey = (i, e) => {
    if (e.key === 'Backspace' && !digits[i] && i > 0) refs.current[i - 1]?.focus();
    if (e.key === 'ArrowLeft' && i > 0) refs.current[i - 1]?.focus();
    if (e.key === 'ArrowRight' && i < 5) refs.current[i + 1]?.focus();
  };

  return (
    <div className={`otp ${invalid ? 'otp-invalid' : ''}`} role="group" aria-label="Code à 6 chiffres">
      {digits.map((d, i) => (
        <input
          key={i}
          ref={(el) => (refs.current[i] = el)}
          className="otp-box"
          inputMode="numeric"
          autoComplete={i === 0 ? 'one-time-code' : 'off'}
          pattern="[0-9]*"
          maxLength={i === 0 ? 6 : 1}
          value={d}
          disabled={disabled}
          aria-label={`Chiffre ${i + 1}`}
          onChange={(e) => onInput(i, e)}
          onKeyDown={(e) => onKey(i, e)}
          onFocus={(e) => e.target.select()}
        />
      ))}
    </div>
  );
}

/** Compte à rebours pour le bouton « Renvoyer le code ». */
export function useCooldown(seconds = 60) {
  const [left, setLeft] = useState(seconds);
  useEffect(() => {
    if (left <= 0) return undefined;
    const t = setTimeout(() => setLeft((l) => l - 1), 1000);
    return () => clearTimeout(t);
  }, [left]);
  return [left, () => setLeft(seconds)];
}
