import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App.jsx';
import { AppProviders } from './lib/auth.jsx';
import { ToastProvider } from './components/ui.jsx';
import ErrorBoundary from './components/ErrorBoundary.jsx';
import './styles.css';

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter>
      <AppProviders>
        <ToastProvider>
          <ErrorBoundary>
            <App />
          </ErrorBoundary>
        </ToastProvider>
      </AppProviders>
    </BrowserRouter>
  </React.StrictMode>,
);

// Service worker : cache des fichiers statiques + réception des notifications push.
// En développement il est aussi enregistré afin de pouvoir tester le push sur localhost.
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js')
      .then((reg) => {
        // Appli installée gardée ouverte des jours : on cherche une nouvelle version au retour sur
        // l'appli, au retour d'internet et toutes les heures
        const check = () => reg.update().catch(() => {});
        document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && check());
        window.addEventListener('online', check);
        setInterval(check, 60 * 60 * 1000);
      })
      .catch((err) => console.warn('Service worker non enregistré :', err));
  });

  // Nouvelle version prête : rechargement automatique dès que l'appli passe en arrière-plan
  // (jamais en pleine saisie), pour ne pas rester sur du code périmé.
  if (navigator.serviceWorker.controller) {
    let updated = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      updated = true;
      if (document.visibilityState === 'hidden') window.location.reload();
    });
    document.addEventListener('visibilitychange', () => {
      if (updated && document.visibilityState === 'hidden') window.location.reload();
    });
  }
}
