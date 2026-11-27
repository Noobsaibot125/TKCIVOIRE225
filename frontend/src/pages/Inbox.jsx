import { Link, Navigate, useNavigate } from 'react-router-dom';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { useFetch, useDocumentTitle } from '../lib/hooks.js';
import { fmtDateTime } from '../lib/format.js';
import { Empty, ErrorBox, Loading } from '../components/ui.jsx';

/** Boîte de notifications in-app (F-47) : consultable même si le push n'a pas été reçu. */
export default function Inbox() {
  useDocumentTitle('Notifications');
  const { user, refresh } = useAuth();
  const navigate = useNavigate();
  const { data, loading, error, reload } = useFetch(user ? '/me/notifications' : null, [user?.id]);
  if (user === null) return <Navigate to="/connexion?suite=/notifications" replace />;

  const open = async (n) => {
    if (!n.read_at) {
      await api.post(`/me/notifications/${n.id}/read`).catch(() => {});
      refresh();
    }
    if (n.url) navigate(n.url);
    else reload();
  };
  const readAll = async () => {
    await api.post('/me/notifications/read-all');
    refresh();
    reload();
  };

  return (
    <main className="main narrow">
      <div className="between">
        <div>
          <div className="eyebrow">Boîte de réception</div>
          <h1 className="h2">Notifications</h1>
        </div>
        {data?.notifications.some((n) => !n.read_at) && (
          <button className="btn btn-sm btn-ghost" onClick={readAll}>
            Tout marquer comme lu
          </button>
        )}
      </div>
      <ErrorBox error={error} onRetry={reload} />
      {loading && <Loading />}
      {data && !data.notifications.length && (
        <Empty title="Aucune notification">
          Les rappels et annonces apparaîtront ici. <Link to="/profil?onglet=notifications" className="linkbtn">Gérer mes notifications</Link>
        </Empty>
      )}
      <div className="stack" style={{ marginTop: 12 }}>
        {data?.notifications.map((n) => (
          <button key={n.id} className="panel" style={{ textAlign: 'left', cursor: 'pointer', borderColor: n.read_at ? undefined : 'var(--accent-border)' }} onClick={() => open(n)}>
            <div className="between" style={{ alignItems: 'flex-start' }}>
              <b style={{ fontSize: 14 }}>
                {!n.read_at && <span className="sr-only">Non lue : </span>}
                {n.title}
              </b>
              {!n.read_at && <span className="pill amber">Nouveau</span>}
            </div>
            <p style={{ marginTop: 6 }}>{n.body}</p>
            <div className="small" style={{ marginTop: 6 }}>{fmtDateTime(n.created_at)}</div>
          </button>
        ))}
      </div>
    </main>
  );
}
