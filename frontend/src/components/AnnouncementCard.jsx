import { useState } from 'react';
import { Link } from 'react-router-dom';
import { fmtDateShort } from '../lib/format.js';
import Icon from './Icon.jsx';
import { DemoBadge } from './ui.jsx';

/** Carte d'annonce ou de classement visuel de circuit (image cliquable en plein écran). */
export default function AnnouncementCard({ item }) {
  const [zoom, setZoom] = useState(false);
  const isRanking = item.kind === 'ranking';
  const updated = item.image_updated_at || item.published_at;

  return (
    <>
      <article className={`panel ann-card ${isRanking ? 'is-ranking' : ''}`}>
        <div className="ann-head">
          <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
            {isRanking ? (
              <span className="pill amber">
                <Icon name="crown" size={12} /> Classement{item.circuit_name ? ` · ${item.circuit_name}` : ''}
              </span>
            ) : (
              <span className="pill grey">
                <Icon name="megaphone" size={12} /> Annonce
              </span>
            )}
            <DemoBadge show={item.is_demo} />
          </div>
          <span className="small">
            {updated ? `${isRanking ? 'Mis à jour le ' : ''}${fmtDateShort(updated)}` : ''}
          </span>
        </div>

        <h3 className="ann-title">{item.title}</h3>

        {item.author_name && (
          <p className="small ann-author">
            Publié par{' '}
            {item.author_gamertag ? (
              <Link to={`/joueurs/${encodeURIComponent(item.author_gamertag)}`} className="linkbtn">
                {item.author_name}
              </Link>
            ) : (
              <b>{item.author_name}</b>
            )}
          </p>
        )}

        {item.image_url && (
          <button
            type="button"
            className="ann-img-btn"
            onClick={() => setZoom(true)}
            aria-label={`Agrandir le visuel : ${item.title}`}
          >
            <img src={item.image_url} alt={item.title} loading="lazy" />
            <span className="ann-img-hint">
              <Icon name="eye" size={13} /> Agrandir
            </span>
          </button>
        )}

        {item.body && <p className="ann-body">{item.body}</p>}

        {item.link && (
          item.link.startsWith('/') ? (
            <Link to={item.link} className="linkbtn" style={{ display: 'inline-block', marginTop: 8 }}>
              En savoir plus →
            </Link>
          ) : (
            <a href={item.link} className="linkbtn" style={{ display: 'inline-block', marginTop: 8 }} target="_blank" rel="noreferrer">
              En savoir plus →
            </a>
          )
        )}
      </article>

      {zoom && item.image_url && (
        <div className="lightbox" role="dialog" aria-modal="true" aria-label={item.title} onClick={() => setZoom(false)}>
          <div className="lightbox-inner" onClick={(e) => e.stopPropagation()}>
            <div className="lightbox-bar">
              <b>{item.circuit_name ? `${item.circuit_name} — ${item.title}` : item.title}</b>
              <div className="row" style={{ gap: 8 }}>
                <a href={item.image_url} target="_blank" rel="noreferrer" className="btn btn-sm">
                  <Icon name="external" size={13} /> Ouvrir
                </a>
                <button type="button" className="circlebtn" onClick={() => setZoom(false)} aria-label="Fermer">
                  <Icon name="x" size={16} />
                </button>
              </div>
            </div>
            <img src={item.image_url} alt={item.title} className="lightbox-img" />
          </div>
        </div>
      )}
    </>
  );
}
