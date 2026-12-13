import Icon from './Icon.jsx';

/**
 * Stream et rediffusion d'un tournoi.
 *  - en direct : bouton rouge vers la chaîne qui diffuse (les autres chaînes en dessous)
 *  - tournoi terminé : « Revoir le tournoi » vers la vidéo exacte (sinon la page des rediffusions de la chaîne)
 *  - avant le tournoi : chaînes prévues, sans « en direct » (un simple test de l'organisateur n'y change rien)
 */
export default function StreamPanel({ stream, completed }) {
  if (!stream) return null;
  const channels = stream.channels || [];
  const replays = stream.replays || [];
  if (!channels.length && !replays.length) return null;
  const live = stream.is_live && !completed;
  const onAir = channels.filter((c) => c.online);
  const first = replays[0];

  return (
    <div className={`panel stream-panel ${live ? 'is-live' : ''}`}>
      <div className="paneltitle">
        {live ? <span className="live-dot">En direct maintenant</span> : completed ? 'Rediffusion' : 'Stream du tournoi'}
      </div>

      {completed ? (
        <>
          {first ? (
            <a href={first.url} target="_blank" rel="noreferrer" className="btn btn-primary">
              <Icon name="eye" size={14} /> Revoir le tournoi
            </a>
          ) : (
            <p className="small" style={{ margin: 0 }}>La rediffusion n'est pas encore disponible. Elle apparaît ici dès qu'elle est trouvée sur la chaîne.</p>
          )}
          {replays.length > 1 && (
            <div className="stack" style={{ marginTop: 10 }}>
              {replays.slice(1).map((r, i) => (
                <a key={r.url} href={r.url} target="_blank" rel="noreferrer" className="linkbtn">
                  Partie {i + 2}{r.title ? ` · ${r.title}` : ''} →
                </a>
              ))}
            </div>
          )}
          {!first && channels.some((c) => c.videos_url) && (
            <div className="row" style={{ gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
              {channels.filter((c) => c.videos_url).map((c) => (
                <a key={c.url} href={c.videos_url} target="_blank" rel="noreferrer" className="btn btn-sm">
                  Rediffusions sur {c.label} · {c.name} <Icon name="external" size={12} />
                </a>
              ))}
            </div>
          )}
        </>
      ) : (
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          {(live && onAir.length ? onAir : channels).map((c) => (
            <a key={c.url} href={c.url} target="_blank" rel="noreferrer" className={`btn ${live ? 'btn-primary' : 'btn-sm'}`}>
              <Icon name="external" size={14} /> {live ? 'Regarder en direct' : 'Chaîne'} · {c.label} {c.name}
            </a>
          ))}
        </div>
      )}
    </div>
  );
}
