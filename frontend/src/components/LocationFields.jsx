import { useState } from 'react';
import { Field } from './ui.jsx';
import { ABIDJAN_COMMUNES, CITIES, OTHER_CITY } from '../lib/places.js';

/**
 * Choix de la ville (liste + « Autre ville ») et de la commune
 * (liste pour Abidjan, saisie libre ailleurs).
 */
export default function LocationFields({ city, commune, onChange, errors = {}, required = false, idPrefix = 'loc' }) {
  const known = !city || CITIES.includes(city);
  const [other, setOther] = useState(!known);
  const star = required ? ' *' : '';
  const selectValue = other ? OTHER_CITY : city || '';

  const pickCity = (e) => {
    const v = e.target.value;
    if (v === OTHER_CITY) {
      setOther(true);
      onChange({ city: '', commune: '' });
    } else {
      setOther(false);
      onChange({ city: v, commune: v === city ? commune : '' });
    }
  };

  return (
    <div className="form-grid">
      <Field label={`Ville${star}`} id={`${idPrefix}-city`} error={errors.city}>
        <select id={`${idPrefix}-city`} className="input" value={selectValue} onChange={pickCity} aria-invalid={Boolean(errors.city)}>
          <option value="">Choisir ta ville…</option>
          {CITIES.map((c) => (
            <option key={c} value={c}>{c}</option>
          ))}
          <option value={OTHER_CITY}>Autre ville…</option>
        </select>
        {other && (
          <input
            className="input"
            style={{ marginTop: 8 }}
            placeholder="Nom de ta ville"
            value={city}
            maxLength={80}
            onChange={(e) => onChange({ city: e.target.value, commune })}
            aria-label="Nom de ta ville"
          />
        )}
      </Field>
      <Field label={`Commune${star}`} id={`${idPrefix}-commune`} error={errors.commune} help={city && city !== 'Abidjan' ? 'Ta commune ou ton quartier.' : undefined}>
        {city === 'Abidjan' ? (
          <select id={`${idPrefix}-commune`} className="input" value={commune} onChange={(e) => onChange({ city, commune: e.target.value })} aria-invalid={Boolean(errors.commune)}>
            <option value="">Choisir ta commune…</option>
            {ABIDJAN_COMMUNES.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
        ) : (
          <input
            id={`${idPrefix}-commune`}
            className="input"
            value={commune}
            maxLength={80}
            disabled={!city}
            placeholder={city ? '' : "Choisis d'abord ta ville"}
            onChange={(e) => onChange({ city, commune: e.target.value })}
            aria-invalid={Boolean(errors.commune)}
          />
        )}
      </Field>
    </div>
  );
}
