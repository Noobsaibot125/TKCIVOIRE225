import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api } from './api.js';

const AuthContext = createContext(null);
const ConfigContext = createContext(null);

export function AppProviders({ children }) {
  const [user, setUser] = useState(undefined); // undefined = chargement
  const [config, setConfig] = useState(null);

  const refresh = useCallback(async () => {
    try {
      const { user } = await api.get('/auth/me');
      setUser(user);
      return user;
    } catch {
      setUser(null);
      return null;
    }
  }, []);

  useEffect(() => {
    refresh();
    api.get('/config').then(setConfig).catch(() => setConfig({}));
  }, [refresh]);

  const auth = useMemo(
    () => ({
      user,
      loading: user === undefined,
      setUser,
      refresh,
      login: async (email, password) => {
        const { user } = await api.post('/auth/login', { email, password });
        setUser(user);
        return user;
      },
      // Étape 1 : envoie le formulaire (photo comprise) → un code est envoyé par e-mail
      signup: (formData) => api.upload('/auth/register', formData),
      // Étape 2 : code reçu par e-mail → compte créé et connecté
      verifySignup: async (email, code) => {
        const { user } = await api.post('/auth/register/verify', { email, code });
        setUser(user);
        return user;
      },
      logout: async () => {
        await api.post('/auth/logout').catch(() => {});
        setUser(null);
      },
      isStaff: user?.role === 'admin' || user?.role === 'organizer',
      isAdmin: user?.role === 'admin',
      can: (perm) => user?.role === 'admin' || (user?.role === 'organizer' && Boolean(user?.permissions?.[perm])),
    }),
    [user, refresh],
  );

  return (
    <ConfigContext.Provider value={config}>
      <AuthContext.Provider value={auth}>{children}</AuthContext.Provider>
    </ConfigContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
export const useConfig = () => useContext(ConfigContext) || {};
