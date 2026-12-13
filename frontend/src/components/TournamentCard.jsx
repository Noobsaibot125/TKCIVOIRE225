import { Link } from 'react-router-dom';
import Icon from './Icon.jsx';
import { DemoBadge } from './ui.jsx';
import { PHASE, REG_STATE, fmtDayMonth, fmtTime, tournamentPhase } from '../lib/format.js';

/** Étiquette « En cours » / « À venir » / « Terminé » (point rouge animé quand le tournoi se joue). */
export function PhaseTag({ t }) {
  const phase = tournamentPhase(t);
  if (t.is_live && ['live', 'upcoming'].includes(phase)) return <span className="tag tag-live"><span className="live-dot">En direct</span></span>;
  if (phase === 'live') return <span className="tag tag-live"><span className="live-dot">En cours</span></span>;
  return <span className={`tag tag-${phase}`}>{PHASE[phase].label}</span>;
}

export default function TournamentCard({ t }) {
  const phase = tournamentPhase(t);
  const state = REG_STATE[t.registration_state] || REG_STATE.closed;
  const n = t.is_external && t.external_entrants != null && t.status !== 'completed' ? t.external_entrants : t.counts.confirmed;
  const spots = t.capacity ? `${n}/${t.capacity} places` : `${n} inscrit${n > 1 ? 's' : ''}`;
  return (
    <article className="event">
      <div
        className={`eventtop ${t.poster_url ? 'has-img' : ''}`}
        style={t.poster_url ? { backgroundImage: `url(${t.poster_url})` } : undefined}
      >
        <div className="row" style={{ gap: 6 }}>
          <PhaseTag t={t} />
          {phase === 'upcoming' && <span className="tag tag-soft">{state.label}</span>}
          <DemoBadge show={t.is_demo} />
          {t.is_external && <span className="source-badge">{t.source === 'startgg' ? 'start.gg' : 'Challonge'}</span>}
        </div>
        <h3>{t.title}</h3>
        {t.subtitle && <p>{t.subtitle}</p>}
      </div>
      <div className="eventbody">
        <div className="eventmeta">
          <span>
            <Icon name="calendar" size={14} /> {fmtDayMonth(t.starts_at)} · {fmtTime(t.starts_at)}
          </span>
          {t.venue && (
            <span>
              <Icon name="pin" size={14} /> {t.venue.split('·')[0].trim()}
            </span>
          )}
        </div>
        <div className="between">
          <span className="small">
            {spots}
            {t.entry_fee ? ` · Participation : ${t.entry_fee}` : ''}
          </span>
          <Link to={`/tournois/${t.slug}`} className="btn btn-sm" aria-label={`Détails de ${t.title}`}>
            Détails
          </Link>
        </div>
      </div>
    </article>
  );
}
