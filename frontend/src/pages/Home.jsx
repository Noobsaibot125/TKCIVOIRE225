import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useFetch, useDocumentTitle } from '../lib/hooks.js';
import { useConfig } from '../lib/auth.jsx';
import { fmtDateLong, fmtTime, REG_STATE, tournamentPhase } from '../lib/format.js';
import TournamentCard from '../components/TournamentCard.jsx';
import InstallHelp from '../components/InstallHelp.jsx';
import Icon from '../components/Icon.jsx';
import { Empty, ErrorBox } from '../components/ui.jsx';
import AnnouncementCard from '../components/AnnouncementCard.jsx';
import StartggCta from '../components/StartggCta.jsx';
import PushPrompt from '../components/PushPrompt.jsx';

/**
 * Ordre du slider : 1. tournois en cours (le jour J) ; 2. tournois à venir aux inscriptions ouvertes ;
 * 3. autres tournois à venir. Les vrais tournois passent avant ceux de démonstration.
 */
function orderForSlider(list) {
  const rank = (t) => {
    const p = tournamentPhase(t);
    if (p === 'live') return 0;
    if (p === 'upcoming') return t.registration_state === 'open' || t.registration_state === 'waitlist' ? 1 : 2;
    return 3;
  };
  return [...list]
    .filter((t) => rank(t) < 3)
    .sort(
      (a, b) =>
        rank(a) - rank(b) ||
        Number(a.is_demo) - Number(b.is_demo) ||
        Number(b.is_featured) - Number(a.is_featured) ||
        new Date(a.starts_at) - new Date(b.starts_at),
    )
    .slice(0, 6);
}

const AUTOPLAY_MS = 6000;
const ANN_AUTOPLAY_MS = 7000;

/** Annonces : une à la fois, défilement auto toutes les quelques secondes, ou au doigt / aux flèches / aux points. */
function AnnouncementSlider({ items }) {
  const track = useRef(null);
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  const goTo = useCallback(
    (i) => {
      const el = track.current;
      if (!el) return;
      const n = (i + items.length) % items.length;
      el.scrollTo({ left: n * el.clientWidth, behavior: reduced ? 'auto' : 'smooth' });
      setIndex(n);
    },
    [items.length, reduced],
  );
  const onScroll = () => {
    const el = track.current;
    if (el) setIndex(Math.round(el.scrollLeft / el.clientWidth));
  };
  useEffect(() => {
    if (items.length < 2 || paused || reduced) return undefined;
    const t = setTimeout(() => goTo(index + 1), ANN_AUTOPLAY_MS);
    return () => clearTimeout(t);
  }, [index, paused, reduced, items.length, goTo]);

  return (
    <section
      className="slider ann-slider"
      aria-roledescription="carrousel"
      aria-label="Annonces"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      onTouchStart={() => setPaused(true)}
      onTouchEnd={() => setPaused(false)}
    >
      <div className="slider-track" ref={track} onScroll={onScroll}>
        {items.map((a, i) => (
          <div className="ann-slide" key={a.id} aria-roledescription="diapositive" aria-label={`${i + 1} sur ${items.length}`}>
            <AnnouncementCard item={a} />
          </div>
        ))}
      </div>
      {items.length > 1 && (
        <>
          <button type="button" className="slider-arrow prev" onClick={() => goTo(index - 1)} aria-label="Annonce précédente">
            <Icon name="chevronLeft" size={18} />
          </button>
          <button type="button" className="slider-arrow next" onClick={() => goTo(index + 1)} aria-label="Annonce suivante">
            <Icon name="chevronRight" size={18} />
          </button>
          <div className="slider-dots" role="tablist" aria-label="Choisir une annonce">
            {items.map((a, i) => (
              <button key={a.id} type="button" role="tab" aria-selected={i === index} aria-label={`Annonce ${i + 1}`} className={i === index ? 'on' : ''} onClick={() => goTo(i)} />
            ))}
          </div>
        </>
      )}
    </section>
  );
}

/** Slider des tournois en cours / à venir (défilement auto, flèches, points, balayage). */
function HeroSlider({ slides }) {
  const track = useRef(null);
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  const goTo = useCallback(
    (i) => {
      const el = track.current;
      if (!el) return;
      const n = (i + slides.length) % slides.length;
      el.scrollTo({ left: n * el.clientWidth, behavior: reduced ? 'auto' : 'smooth' });
      setIndex(n);
    },
    [slides.length, reduced],
  );

  // Met à jour le point actif quand l'utilisateur fait défiler au doigt
  const onScroll = () => {
    const el = track.current;
    if (el) setIndex(Math.round(el.scrollLeft / el.clientWidth));
  };

  useEffect(() => {
    if (slides.length < 2 || paused || reduced) return undefined;
    const t = setTimeout(() => goTo(index + 1), AUTOPLAY_MS);
    return () => clearTimeout(t);
  }, [index, paused, reduced, slides.length, goTo]);

  return (
    <section
      className="slider"
      aria-roledescription="carrousel"
      aria-label="Tournois en cours et à venir"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <div className="slider-track" ref={track} onScroll={onScroll}>
        {slides.map((t, i) => {
          const phase = tournamentPhase(t);
          return (
            <article
              key={t.id}
              className={`hero slide ${t.poster_url ? 'has-img' : ''}`}
              style={t.poster_url ? { backgroundImage: `url(${t.poster_url})` } : undefined}
              aria-roledescription="diapositive"
              aria-label={`${i + 1} sur ${slides.length} : ${t.title}`}
            >
              <div className="eyebrow">
                {phase === 'live' ? <span className="live-dot">En cours</span> : 'À venir'}
                {t.is_demo && ' · Événement démo'}
              </div>
              <h2>{t.title}</h2>
              <p>
                {fmtDateLong(t.starts_at)} · {fmtTime(t.starts_at)}
                {t.venue ? ` · ${t.venue}` : ''}
              </p>
              <div className="row">
                <Link to={`/tournois/${t.slug}`} className="btn btn-primary" tabIndex={i === index ? 0 : -1}>
                  Voir le tournoi <Icon name="arrow" size={14} />
                </Link>
                <span className="pill">{phase === 'live' ? 'Tournoi en cours' : REG_STATE[t.registration_state]?.label}</span>
              </div>
            </article>
          );
        })}
      </div>
      {slides.length > 1 && (
        <>
          <button type="button" className="slider-arrow prev" onClick={() => goTo(index - 1)} aria-label="Tournoi précédent">
            <Icon name="chevronLeft" size={18} />
          </button>
          <button type="button" className="slider-arrow next" onClick={() => goTo(index + 1)} aria-label="Tournoi suivant">
            <Icon name="chevronRight" size={18} />
          </button>
          <div className="slider-dots" role="tablist" aria-label="Choisir un tournoi">
            {slides.map((t, i) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={i === index}
                aria-label={t.title}
                className={i === index ? 'on' : ''}
                onClick={() => goTo(i)}
              />
            ))}
          </div>
        </>
      )}
    </section>
  );
}

export default function Home() {
  useDocumentTitle('');
  const config = useConfig();
  const home = config.home || {};
  const { data, loading, error, reload } = useFetch('/tournaments?status=upcoming&limit=7');
  const ann = useFetch('/announcements');
  const [hideInstall, setHideInstall] = useState(() => {
    try {
      return localStorage.getItem('tci-hide-install') === '1';
    } catch {
      return false;
    }
  });

  // Jamais de tournoi passé sur l'accueil : seulement « En cours » et « À venir »
  const list = (data?.tournaments || []).filter((t) => ['live', 'upcoming'].includes(tournamentPhase(t)));
  const slides = orderForSlider(list);
  const featured = slides[0];
  const others = list.filter((t) => t !== featured);
  const words = (home.title || 'Le combat continue.').split(' ');
  const cut = Math.ceil(words.length / 2);
  const titleA = words.slice(0, cut).join(' ');
  const titleB = words.slice(cut);

  return (
    <main className="main">
      <div className="eyebrow">{home.eyebrow || 'La communauté en mouvement'}</div>
      <h1 className="h1">
        {titleA}
        {titleB.length > 0 && (
          <>
            {' '}
            <br className="home-title-br" />
            {titleB.join(' ')}
          </>
        )}
      </h1>
      <p className="sub" style={{ maxWidth: 520 }}>
        {home.subtitle || 'Retrouve les prochains tournois, inscris-toi et suis les performances de la communauté.'}
      </p>

      <ErrorBox error={error} onRetry={reload} />
      {loading && <div className="hero skeleton" style={{ border: 0 }} aria-label="Chargement" />}
      {!loading && slides.length > 0 && <HeroSlider slides={slides} />}
      <PushPrompt />
      <StartggCta />
      {!loading && !featured && !error && (
        <div style={{ marginTop: 18 }}>
          <Empty title="Aucun tournoi à venir pour le moment">Les prochains rendez-vous seront annoncés ici.</Empty>
        </div>
      )}

      {ann.data?.announcements?.length > 0 && (
        <>
          <div className="sectionrow">
            <strong>Annonces</strong>
          </div>
          <AnnouncementSlider items={ann.data.announcements} />
        </>
      )}

      <div className="sectionrow">
        <strong>Tournois à venir</strong>
        <Link to="/tournois" className="linkbtn">
          Tout voir →
        </Link>
      </div>
      {!loading && others.length === 0 && featured && <p className="small">Pas d'autre tournoi programmé pour l'instant.</p>}
      <div className="tlist">
        {others.map((t) => (
          <TournamentCard key={t.id} t={t} />
        ))}
      </div>

      {!hideInstall && (
        <div style={{ marginTop: 24 }}>
          <InstallHelp
            compact
            onDismiss={() => {
              setHideInstall(true);
              try {
                localStorage.setItem('tci-hide-install', '1');
              } catch {
                /* stockage indisponible */
              }
            }}
          />
        </div>
      )}
    </main>
  );
}
