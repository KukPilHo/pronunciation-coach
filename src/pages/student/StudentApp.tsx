import { useEffect } from 'react';
import { Shell } from '../../components/Shell';
import { getSettings } from '../../data/repo';
import { preloadLocalEngine } from '../../engine/client';
import { useRoute } from '../../lib/router';
import { StudentHome } from './Home';
import { Practice } from './Practice';

export function StudentApp() {
  const route = useRoute();

  // Warm up the in-browser assessment model as soon as a student enters so it
  // downloads while they browse and listen to the native sample audio.
  useEffect(() => {
    void getSettings().then((s) => {
      if (s.engine === 'local') void preloadLocalEngine().catch(() => {});
    });
  }, []);

  return (
    <Shell subtitle="듣고 · 따라 읽고 · 소리별로 고치기">
      {route[1] === 'a' && route[2] ? <Practice key={route[2]} assignmentId={route[2]} /> : <StudentHome />}
    </Shell>
  );
}
