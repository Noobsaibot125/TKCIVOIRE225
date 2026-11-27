import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// En développement, /api et /uploads sont relayés vers l'API Express :
// le cookie de session reste ainsi sur la même origine.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    // Accès à distance via un tunnel Cloudflare (lien https://….trycloudflare.com)
    allowedHosts: ['.trycloudflare.com'],
    // Pas de rechargement « à chaud » : sur mobile, la connexion se coupe quand on change
    // d'appli (ex. aller lire le code dans la boîte mail) et Vite rechargeait alors toute la
    // page, ce qui effaçait l'inscription en cours. Les modifications restent en ligne :
    // elles s'appliquent au prochain chargement de page.
    hmr: false,
    ws: false,
    proxy: {
      '/api': 'http://localhost:4000',
      '/uploads': 'http://localhost:4000',
    },
  },
  preview: {
    port: 5173,
    proxy: {
      '/api': 'http://localhost:4000',
      '/uploads': 'http://localhost:4000',
    },
  },
});
