import { useEffect, useState } from 'react';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { useFetch, useDocumentTitle } from '../lib/hooks.js';
import { dayKey, fmtDateLong, fmtDateTime, fmtTime, JOB_STATUS } from '../lib/format.js';
import { AdminHead } from './AdminLayout.jsx';
import { Empty, ErrorBox, Field, Loading, Modal, StatusPill, useToast } from '../components/ui.jsx';

const KIND = { reminder: 'Rappel auto', manual: 'Manuel', change: 'Modification', new_tournament: 'Nouveau tournoi', result: 'Résultat perso' };

/** Centre de notifications : composition, ciblage, envoi immédiat ou programmé, historique et journal. */
export default function Notifications() {
  useDocumentTitle('Notifications');
  const { can, isAdmin } = useAuth();
  const toast = useToast();
  const [status, setStatus] = useState('all');
  const { data, loading, error, reload } = useFetch(`/admin/notifications?status=${status}`);
  const tournaments = useFetch('/admin/tournaments?status=all');
  const [form, setForm] = useState({ title: '', body: '', target: isAdmin ? 'all_members' : 'tournament_registrants', tournament_id: '', category: 'announcements', mode: 'now', send_at: '' });
  const [errors, setErrors] = useState({});
  const [sendError, setSendError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [logs, setLogs] = useState(null);

  const needsTournament = ['tournament_registrants', 'tournament_present'].includes(form.target);
  const targets = Object.entries(data?.targets || {}).filter(
    ([k]) => k !== 'tournament_results' && (isAdmin || ['tournament_registrants', 'tournament_present'].includes(k)),
  );

  const send = async (e) => {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    setSendError(null);
    try {
      const payload = {
        title: form.title,
        body: form.body,
        target: form.target,
        category: form.category,
        tournament_id: needsTournament || form.tournament_id ? Number(form.tournament_id) || null : null,
        send_at: form.mode === 'later' ? form.send_at : null,
      };
      const { job } = await api.post('/admin/notifications', payload);
      toast(job.status === 'sent' ? `Envoyée à ${job.stats?.recipients ?? 0} destinataire(s) · ${job.stats?.push_sent ?? 0} push.` : 'Notification programmée.');
      setForm({ ...form, title: '', body: '', send_at: '' });
      reload();
    } catch (err) {
      setErrors(err.fields || {});
      setSendError(err);
    } finally {
      setBusy(false);
    }
  };

  const act = async (j, path, msg) => {
    try {
      const r = await api.post(`/admin/notifications/${j.id}/${path}`);
      const st = r?.stats;
      if (st && !st.recipients) toast("Envoyée, mais à personne : aucun destinataire pour cette cible (ex. aucun inscrit au tournoi).", 'error');
      else if (st) toast(`Envoyée à ${st.recipients} personne(s) · ${st.push_sent} sur mobile${st.push_sent ? '' : " (aucun n'a activé les notifications sur son téléphone)"}.`);
      else toast(msg);
      reload();
    } catch (e) {
      toast(e.message, 'error');
    }
  };
  const showLogs = async (j) => setLogs(await api.get(`/admin/notifications/${j.id}/logs`));

  return (
    <>
      <AdminHead title="Notifications" sub="Messages ciblés, immédiats ou programmés. Chaque message est aussi déposé dans la boîte in-app des destinataires." />
      {data && (
        <div className="small" style={{ marginBottom: 12 }}>
          {data.push.active_subscriptions} appareil(s) abonné(s) · {data.push.subscribed_users} joueur(s)
        </div>
      )}
      <div className="adminrow">
        <section className="card">
          <h3>Historique</h3>
          <select className="input" style={{ width: 'auto', marginBottom: 10 }} value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Filtrer par statut">
            <option value="all">Tous les statuts</option>
            {Object.entries(JOB_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
          </select>
          <ErrorBox error={error} onRetry={reload} />
          {loading && <Loading />}
          {data && !data.jobs.length && <Empty title="Aucune notification" />}
          {data?.jobs.map((j) => (
            <div className="mini" key={j.id} style={{ alignItems: 'flex-start' }}>
              <div style={{ minWidth: 0 }}>
                <b>{j.title}</b>
                <span className="small">{j.body}</span>
                <span className="small">
                  {KIND[j.kind]} · {data.targets[j.target]}
                  {j.tournament_title ? ` · ${j.tournament_title}` : ''} · {j.status === 'sent' ? `envoyée ${fmtDateTime(j.sent_at)}` : fmtDateTime(j.send_at)}
                  {j.stats ? ` · ${j.stats.recipients} dest., ${j.stats.push_sent} push OK, ${j.stats.push_failed + j.stats.push_expired} échec(s)` : ''}
                  {j.cancelled_reason ? ` · ${j.cancelled_reason}` : ''}
                </span>
              </div>
              <div className="stack" style={{ alignItems: 'flex-end', gap: 6 }}>
                <StatusPill map={JOB_STATUS} value={j.status} />
                {j.status === 'pending' && can('send_notifications') && (
                  <div className="row" style={{ gap: 4 }}>
                    <button className="btn btn-sm" onClick={() => act(j, 'send-now', 'Envoyée.')}>Envoyer</button>
                    <button className="btn btn-sm btn-danger" onClick={() => act(j, 'cancel', 'Annulée.')}>Annuler</button>
                  </div>
                )}
                {['sent', 'failed'].includes(j.status) && <button className="btn btn-sm btn-ghost" onClick={() => showLogs(j)}>Journal</button>}
              </div>
            </div>
          ))}
        </section>

        <section className="card">
          <h3>Nouveau message</h3>
          {!can('send_notifications') ? (
            <p className="small">Ton rôle ne permet pas d'envoyer de notifications.</p>
          ) : (
            <form onSubmit={send} noValidate>
              <Field label="Destinataires" id="n-target" error={errors.target}>
                <select id="n-target" className="input" value={form.target} onChange={(e) => setForm({ ...form, target: e.target.value })}>
                  {targets.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </Field>
              {(needsTournament || isAdmin) && (
                <Field label={needsTournament ? 'Tournoi *' : 'Tournoi lié (facultatif)'} id="n-t" error={errors.tournament_id}>
                  <select id="n-t" className="input" value={form.tournament_id} onChange={(e) => setForm({ ...form, tournament_id: e.target.value })}>
                    <option value="">—</option>
                    {(tournaments.data?.tournaments || []).filter((t) => t.status !== 'draft').map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}
                  </select>
                </Field>
              )}
              <Field label="Catégorie" id="n-cat" help="Le joueur peut désactiver chaque catégorie de push dans ses préférences.">
                <select id="n-cat" className="input" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
                  <option value="announcements">Annonce</option>
                  <option value="changes">Changement important (horaire, lieu, annulation)</option>
                  <option value="reminders">Rappel</option>
                </select>
              </Field>
              <Field label="Titre *" id="n-title" error={errors.title}>
                <input id="n-title" className="input" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} maxLength={120} />
              </Field>
              <Field label="Message *" id="n-body" error={errors.body} help={`${form.body.length}/500 · Ne publie que des informations exactes.`}>
                <textarea id="n-body" className="input" rows={4} value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} maxLength={500} />
              </Field>
              <div className="seg" style={{ marginTop: 14 }} role="group" aria-label="Moment d'envoi">
                <button type="button" className={form.mode === 'now' ? 'on' : ''} onClick={() => setForm({ ...form, mode: 'now' })}>Envoyer maintenant</button>
                <button type="button" className={form.mode === 'later' ? 'on' : ''} onClick={() => setForm({ ...form, mode: 'later' })}>Programmer</button>
              </div>
              {form.mode === 'later' && (
                <Field label="Date et heure d'envoi (Abidjan)" id="n-at" error={errors.send_at}>
                  <input id="n-at" className="input" type="datetime-local" value={form.send_at} onChange={(e) => setForm({ ...form, send_at: e.target.value })} />
                </Field>
              )}
              <ErrorBox error={sendError} />
              <button className="btn btn-primary btn-block" style={{ marginTop: 16 }} disabled={busy || !form.title || !form.body || (form.mode === 'later' && !form.send_at)}>
                {busy ? 'Envoi…' : form.mode === 'now' ? 'Envoyer' : 'Programmer'}
              </button>
            </form>
          )}
        </section>
      </div>

      {logs && (
        <Modal title={`Journal · ${logs.job.title}`} onClose={() => setLogs(null)}>
          <p className="small">
            Boîte in-app : {logs.inbox.delivered} message(s) déposé(s), {logs.inbox.read} lu(s).
            {logs.job.stats && ` Push : ${logs.job.stats.push_sent} envoyé(s), ${logs.job.stats.push_failed} échec(s), ${logs.job.stats.push_expired} abonnement(s) expiré(s), ${logs.job.stats.push_opted_out} désactivé(s) par le joueur.`}
          </p>
          {!logs.logs.length && <p className="small">Aucune tentative push (aucun appareil abonné parmi les destinataires).</p>}
          {logs.logs.map((l) => (
            <div className="mini" key={l.id}>
              <div>
                <b>{l.gamertag}</b>
                <span className="small">{l.device_label || (l.user_agent || '').slice(0, 40)} · {fmtDateTime(l.created_at)}{l.error ? ` · ${l.error.slice(0, 80)}` : ''}</span>
              </div>
              <span className={`pill ${l.status === 'sent' ? 'green' : l.status === 'skipped' ? 'grey' : 'red'}`}>
                {{ sent: 'Envoyé', failed: 'Échec', expired: 'Expiré', skipped: 'Ignoré' }[l.status]}{l.status_code ? ` · ${l.status_code}` : ''}
              </span>
            </div>
          ))}
        </Modal>
      )}
    </>
  );
}

/** Programmation : calendrier des envois en attente. */
export function Schedule() {
  useDocumentTitle('Programmation');
  const { can } = useAuth();
  const toast = useToast();
  const { data, loading, error, reload } = useFetch('/admin/notifications?status=pending');
  const [groups, setGroups] = useState([]);
  useEffect(() => {
    if (!data) return;
    const g = {};
    for (const j of data.jobs) (g[dayKey(j.send_at)] ||= []).push(j);
    setGroups(Object.entries(g).sort(([a], [b]) => a.localeCompare(b)));
  }, [data]);
  const cancel = async (j) => {
    try {
      await api.post(`/admin/notifications/${j.id}/cancel`);
      toast('Notification annulée.');
      reload();
    } catch (e) {
      toast(e.message, 'error');
    }
  };

  return (
    <>
      <AdminHead title="Programmation" sub="Envois en attente, vérifiés chaque minute par le planificateur. Un envoi n'a lieu qu'une seule fois par destinataire." />
      <ErrorBox error={error} onRetry={reload} />
      {loading && <Loading />}
      {data && !data.jobs.length && <Empty title="Aucun envoi programmé">Les rappels sont créés automatiquement à la publication d'un tournoi.</Empty>}
      <div className="stack">
        {groups.map(([day, jobs]) => (
          <section className="card" key={day}>
            <h3>{fmtDateLong(jobs[0].send_at)}</h3>
            {jobs.map((j) => (
              <div className="mini" key={j.id}>
                <div>
                  <b>{fmtTime(j.send_at)} · {j.title}</b>
                  <span className="small">{KIND[j.kind]} · {data.targets[j.target]}{j.tournament_title ? ` · ${j.tournament_title}` : ''}</span>
                </div>
                <div className="row" style={{ gap: 6 }}>
                  <StatusPill map={JOB_STATUS} value={j.status} />
                  {can('send_notifications') && <button className="btn btn-sm btn-danger" onClick={() => cancel(j)}>Annuler</button>}
                </div>
              </div>
            ))}
          </section>
        ))}
      </div>
    </>
  );
}
