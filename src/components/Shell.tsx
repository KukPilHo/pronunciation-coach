import type { ReactNode } from 'react';
import { LogOut, Mic } from 'lucide-react';
import { useAuth } from '../auth';
import { navigate } from '../lib/router';
import { cx } from './ui';

export interface Tab {
  path: string;
  label: string;
  icon: ReactNode;
}

export function Shell({ tabs, active, children, subtitle }: { tabs?: Tab[]; active?: string; children: ReactNode; subtitle: string }) {
  const { user, logout } = useAuth();
  return (
    <div className="min-h-screen bg-slate-50 flex flex-col text-slate-800 selection:bg-indigo-100 selection:text-indigo-900">
      <header className="bg-white border-b border-slate-200 sticky top-0 z-30 shadow-xs">
        <div className="max-w-6xl mx-auto px-4 sm:px-6">
          <div className="py-3 flex items-center justify-between gap-3">
            <button type="button" onClick={() => navigate(user?.role === 'teacher' ? '/t/texts' : '/s')} className="flex items-center gap-3 text-left min-w-0">
              <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-indigo-600 to-blue-700 flex items-center justify-center text-white shadow-sm shrink-0">
                <Mic className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h1 className="text-lg font-extrabold text-slate-900 tracking-tight truncate">대치써밋 발음 코치</h1>
                <p className="text-xs text-slate-500 truncate">{subtitle}</p>
              </div>
            </button>
            <div className="flex items-center gap-2 shrink-0">
              <span className="hidden sm:inline text-sm font-semibold text-slate-700">
                {user?.name}
                <span className="ml-1 font-medium text-slate-400">{user?.role === 'teacher' ? '선생님' : user?.grade}</span>
              </span>
              <button type="button" onClick={logout} className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-slate-800 px-2 py-1.5 rounded-lg hover:bg-slate-100">
                <LogOut className="w-3.5 h-3.5" /> 로그아웃
              </button>
            </div>
          </div>
          {tabs && (
            <nav className="flex gap-1 overflow-x-auto custom-scrollbar -mb-px">
              {tabs.map((t) => (
                <button
                  key={t.path}
                  type="button"
                  onClick={() => navigate(t.path)}
                  className={cx(
                    'flex items-center gap-1.5 px-3.5 py-2.5 text-sm font-semibold border-b-2 whitespace-nowrap transition-colors',
                    active === t.path ? 'border-indigo-600 text-indigo-700' : 'border-transparent text-slate-500 hover:text-slate-800',
                  )}
                >
                  {t.icon}
                  {t.label}
                </button>
              ))}
            </nav>
          )}
        </div>
      </header>
      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-6 pb-16">{children}</main>
    </div>
  );
}
