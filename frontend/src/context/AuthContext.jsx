import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { api, getToken, setToken } from '../api/client';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [company, setCompany] = useState(null);
  const [caves, setCaves] = useState([]);
  const [activeCaveId, setActiveCaveId] = useState('ALL');
  const [loading, setLoading] = useState(true);

  const loadSession = useCallback(async () => {
    const token = getToken();
    if (!token) {
      setUser(null);
      setLoading(false);
      return;
    }
    try {
      const data = await api('/api/auth/me');
      setUser(data.user);
      setCompany(data.company);
      setCaves(data.caves || []);
      const isGlobal =
        data.user.isOwner ||
        ['ADMIN', 'ACCOUNTANT', 'AUDITOR'].includes(data.user.role);
      setActiveCaveId(isGlobal ? 'ALL' : String(data.user.cave_id || ''));
    } catch {
      setToken('');
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSession();
    const handler = () => setUser(null);
    window.addEventListener('cb-unauthorized', handler);
    return () => window.removeEventListener('cb-unauthorized', handler);
  }, [loadSession]);

  const login = async (email, password) => {
    const data = await api('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    setToken(data.token);
    await loadSession();
    return data.user;
  };

  const logout = async () => {
    try {
      await api('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    setToken('');
    setUser(null);
  };

  const isGlobalViewer =
    Boolean(user?.isOwner) ||
    ['ADMIN', 'ACCOUNTANT', 'AUDITOR'].includes(user?.role);

  return (
    <AuthContext.Provider
      value={{
        user,
        company,
        caves,
        activeCaveId,
        setActiveCaveId,
        loading,
        login,
        logout,
        reload: loadSession,
        isGlobalViewer,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
