import { createContext, useContext, useEffect, useState } from 'react';
import { api, getToken, setToken } from './api.js';

const Ctx = createContext(null);
export const useAuth = () => useContext(Ctx);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!getToken()) { setReady(true); return; }
    api.get('/api/auth/me').then(setUser).catch(() => setToken(null)).finally(() => setReady(true));
  }, []);

  const finish = (d) => { setToken(d.token); setUser(d.user); };
  const value = {
    user, ready,
    login: async (email, password) => finish(await api.post('/api/auth/login', { email, password })),
    register: async (name, email, password) => finish(await api.post('/api/auth/register', { name, email, password })),
    logout: () => { setToken(null); setUser(null); },
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
