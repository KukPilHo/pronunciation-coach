import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { getUser, login as repoLogin } from './data/repo';
import { prepareSampleAudio } from './data/prepare';
import { ensureSeed } from './data/seed';
import type { User } from './data/types';

interface Auth {
  user: User | null;
  ready: boolean;
  login: (loginId: string, password: string) => Promise<boolean>;
  logout: () => void;
}
const Ctx = createContext<Auth>(null!);
const KEY = 'pc.userId';

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    (async () => {
      await ensureSeed();
      const id = localStorage.getItem(KEY);
      if (id) setUser((await getUser(id)) ?? null);
      setReady(true);
      void prepareSampleAudio();
    })();
  }, []);

  const login = useCallback(async (loginId: string, password: string) => {
    const u = await repoLogin(loginId, password);
    if (!u) return false;
    localStorage.setItem(KEY, u.id);
    setUser(u);
    return true;
  }, []);
  const logout = useCallback(() => {
    localStorage.removeItem(KEY);
    setUser(null);
    window.location.hash = '';
  }, []);

  return <Ctx.Provider value={{ user, ready, login, logout }}>{children}</Ctx.Provider>;
}

export const useAuth = () => useContext(Ctx);
