import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api } from './api.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(undefined); // undefined = checking, null = signed out
  const [meta, setMeta] = useState(null);

  const loadMeta = useCallback(async (u) => {
    if (u?.school_id) setMeta(await api('/meta'));
    else setMeta(null);
  }, []);

  useEffect(() => {
    api('/auth/me')
      .then(async ({ user: u }) => {
        await loadMeta(u);
        setUser(u);
      })
      .catch(() => setUser(null));
    const onUnauthorized = () => {
      setUser(null);
      setMeta(null);
    };
    window.addEventListener('sms:unauthorized', onUnauthorized);
    return () => window.removeEventListener('sms:unauthorized', onUnauthorized);
  }, [loadMeta]);

  const login = async (email, password) => {
    const { user: u } = await api('/auth/login', { method: 'POST', body: { email, password } });
    await loadMeta(u);
    setUser(u);
    return u;
  };

  const logout = async () => {
    await api('/auth/logout', { method: 'POST' }).catch(() => {});
    setUser(null);
    setMeta(null);
  };

  const refreshMeta = () => loadMeta(user);

  return <AuthContext.Provider value={{ user, meta, login, logout, refreshMeta }}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);

export const isManager = (u) => u && ['headteacher', 'staff'].includes(u.role);
export const isStaff = (u) => u && ['headteacher', 'staff', 'teacher'].includes(u.role);
export const isFamily = (u) => u && ['student', 'parent'].includes(u.role);
