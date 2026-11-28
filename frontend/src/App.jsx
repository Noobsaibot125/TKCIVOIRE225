import { Route, Routes } from 'react-router-dom';
import Layout from './components/Layout.jsx';
import Home from './pages/Home.jsx';
import Tournaments from './pages/Tournaments.jsx';
import TournamentDetail from './pages/TournamentDetail.jsx';
import Register from './pages/Register.jsx';
import Results from './pages/Results.jsx';
import Rankings from './pages/Rankings.jsx';
import Player from './pages/Player.jsx';
import Profile from './pages/Profile.jsx';
import Inbox from './pages/Inbox.jsx';
import { Login, Signup, SignupForm, Forgot, Reset } from './pages/AuthPages.jsx';
import { Privacy, NotFound } from './pages/Misc.jsx';
import GuideStartgg from './pages/GuideStartgg.jsx';
import AdminLayout from './admin/AdminLayout.jsx';
import Dashboard from './admin/Dashboard.jsx';
import TournamentsAdmin from './admin/TournamentsAdmin.jsx';
import TournamentForm from './admin/TournamentForm.jsx';
import TournamentManage from './admin/TournamentManage.jsx';
import Import from './admin/Import.jsx';
import Notifications, { Schedule } from './admin/Notifications.jsx';
import AnnouncementsAdmin from './admin/AnnouncementsAdmin.jsx';
import Users from './admin/Users.jsx';
import RankingsAdmin from './admin/RankingsAdmin.jsx';
import Settings, { Audit } from './admin/Settings.jsx';

export default function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Home />} />
        <Route path="tournois" element={<Tournaments />} />
        <Route path="tournois/:slug" element={<TournamentDetail />} />
        <Route path="tournois/:slug/inscription" element={<Register />} />
        <Route path="resultats" element={<Results />} />
        <Route path="classements" element={<Rankings />} />
        <Route path="joueurs/:gamertag" element={<Player />} />
        <Route path="profil" element={<Profile />} />
        <Route path="notifications" element={<Inbox />} />
        <Route path="connexion" element={<Login />} />
        <Route path="inscription" element={<Signup />} />
        <Route path="inscription/:type" element={<SignupForm />} />
        <Route path="mot-de-passe-oublie" element={<Forgot />} />
        <Route path="reinitialiser" element={<Reset />} />
        <Route path="confidentialite" element={<Privacy />} />
        <Route path="guide/start-gg" element={<GuideStartgg />} />
        <Route path="*" element={<NotFound />} />
      </Route>
      <Route path="admin" element={<AdminLayout />}>
        <Route index element={<Dashboard />} />
        <Route path="tournois" element={<TournamentsAdmin />} />
        <Route path="tournois/nouveau" element={<TournamentForm />} />
        <Route path="import" element={<Import />} />
        <Route path="tournois/:id" element={<TournamentManage />} />
        <Route path="tournois/:id/modifier" element={<TournamentForm />} />
        <Route path="inscriptions" element={<TournamentsAdmin pick="inscriptions" key="i" />} />
        <Route path="check-in" element={<TournamentsAdmin pick="check-in" key="c" />} />
        <Route path="resultats" element={<TournamentsAdmin pick="resultats" key="r" />} />
        <Route path="annonces" element={<AnnouncementsAdmin />} />
        <Route path="notifications" element={<Notifications />} />
        <Route path="programmation" element={<Schedule />} />
        <Route path="joueurs" element={<Users />} />
        <Route path="classements" element={<RankingsAdmin />} />
        <Route path="parametres" element={<Settings />} />
        <Route path="journal" element={<Audit />} />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  );
}
