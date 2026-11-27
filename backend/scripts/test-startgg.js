// Vérifie le jeton start.gg et affiche un tournoi (sans rien enregistrer).
// Usage : npm run test:startgg -- https://www.start.gg/tournament/mon-tournoi
import { config } from '../src/config.js';
import { getTournament, parseStartggUrl } from '../src/integrations/startgg.js';

const url = process.argv[2] || 'https://www.start.gg/tournament/nightwolf';
const ref = parseStartggUrl(url);

try {
  if (!config.integrations.startgg.apiToken) {
    throw new Error('STARTGG_API_TOKEN est vide dans backend/.env.');
  }
  if (!ref) throw new Error(`Lien start.gg non reconnu : ${url}`);
  const t = await getTournament(ref.tournamentSlug);
  const fmt = (d) => (d ? new Date(d).toLocaleString('fr-FR', { timeZone: 'Africa/Abidjan' }) : '—');
  console.info('✔ Jeton start.gg valide.');
  console.info(`✔ Tournoi trouvé : ${t.name}`);
  console.info(`  Dates   : ${fmt(t.startsAt)} → ${fmt(t.endsAt)} (Abidjan)`);
  console.info(`  Lieu    : ${[t.venue, t.address].filter(Boolean).join(' · ') || '—'}`);
  console.info(`  Inscrits: ${t.entrants ?? '—'}`);
  console.info(`  Affiche : ${t.image ? 'oui' : 'non'}`);
  for (const e of t.events) {
    console.info(`  • Événement « ${e.name} » (${e.game || 'jeu ?'}) : ${e.entrants ?? 0} inscrits, état ${e.state}${e.isTekken ? '  ← Tekken' : ''}`);
  }
} catch (e) {
  console.error(`✖ ${e.message}`);
  process.exitCode = 1;
}
