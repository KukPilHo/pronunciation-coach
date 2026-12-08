import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { clearSession, getSession, login as repoLogin } from './data/repo';
import { preparePilotAudio, prepareSampleAudio } from './data/prepare';
import { ensureSeed } from './data/seed';
import type { Session } from './data/types';

interface Auth {
  /** Same shape as the academy system's GET /me (+ student fields). */
  user: Session | null;
  ready: boolean;
  login: (login: string, password: string) => Promise<boolean>;
  logout: () => void;
}
const Ctx = createContext<Auth>(null!);
const KEY = 'pc.v2.userId';

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    (async () => {
      await ensureSeed();
      const id = localStorage.getItem(KEY);
      const session = id ? await getSession(id) : null;
      if (id && !session) localStorage.removeItem(KEY);
      setUser(session);
      setReady(true);
      if (session) void prepareSampleAudio().then(preparePilotAudio);
    })();
  }, []);

  const login = useCallback(async (loginId: string, password: string) => {
    const session = await repoLogin(loginId, password);
    if (!session) return false;
    localStorage.setItem(KEY, session.user_id);
    setUser(session);
    void prepareSampleAudio().then(preparePilotAudio);
    return true;
  }, []);
  const logout = useCallback(() => {
    localStorage.removeItem(KEY);
    clearSession();
    setUser(null);
    window.location.hash = '';
  }, []);

  return <Ctx.Provider value={{ user, ready, login, logout }}>{children}</Ctx.Provider>;
}

export const useAuth = () => useContext(Ctx);

/** Staff can manage; students only practise. */
export const isStaff = (u: Session | null) => u?.kind === 'staff';
