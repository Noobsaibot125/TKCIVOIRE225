import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { fmtDateShort } from '../lib/format.js';
import Icon from './Icon.jsx';
import { DemoBadge } from './ui.jsx';

/** Carte d'annonce ou de classement visuel de circuit (image cliquable en plein écran). */
export default function AnnouncementCard({ item }) {
  const [zoom, setZoom] = useState(false);
  const [copied, setCopied] = useState(false);
  const cardRef = useRef(null);
  const isRanking = item.kind === 'ranking';
  const updated = item.image_updated_at || item.published_at;

  // Lien partagé (« ?annonce=ID ») : l'annonce s'ouvre directement en grand, la carte est mise en vue
  useEffect(() => {
    if (!item.id || new URLSearchParams(window.location.search).get('annonce') !== String(item.id)) return;
    cardRef.current?.scrollIntoView({ block: 'center' });
    if (item.image_url) setZoom(true);
  }, [item.id, item.image_url]);

  // Partage du lien de l'annonce : feuille de partage du téléphone, sinon copie dans le presse-papiers
  const share = async () => {
    const url = new URL(window.location.pathname, window.location.origin);
    url.searchParams.set('annonce', item.id);
    const title = item.circuit_name ? `${item.circuit_name} — ${item.title}` : item.title;
    if (navigator.share) {
      try {
        await navigator.share({ title: `${title} — Tekken Côte d'Ivoire`, text: title, url: url.href });
        return;
      } catch (err) {
        if (err?.name === 'AbortError') return;
      }
    }
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url.href);
      } else {
        const ta = document.createElement('textarea');
        ta.value = url.href;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    } catch {
      window.prompt('Copie ce lien :', url.href);
    }
  };

  return (
    <>
      <article ref={cardRef} className={`panel ann-card ${isRanking ? 'is-ranking' : ''}`}>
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
                <button type="button" className="circlebtn" onClick={share} aria-label={copied ? 'Lien copié' : "Partager le lien de l'annonce"} title={copied ? 'Lien copié' : 'Partager'}>
                  <Icon name={copied ? 'check' : 'share'} size={16} />
                </button>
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
