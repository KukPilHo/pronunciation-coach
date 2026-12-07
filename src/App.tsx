import { useEffect } from 'react';
import { Loader2 } from 'lucide-react';
import { useAuth } from './auth';
import { navigate, useRoute } from './lib/router';
import { Login } from './pages/Login';
import { StudentApp } from './pages/student/StudentApp';
import { TeacherApp } from './pages/teacher/TeacherApp';

export default function App() {
  const { user, ready } = useAuth();
  const route = useRoute();
  const home = user?.role === 'teacher' ? 't' : 's';

  // Keep each role inside its own area.
  useEffect(() => {
    if (user && route[0] !== home) navigate(home === 't' ? '/t/texts' : '/s');
  }, [user, route, home]);

  if (!ready) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <Loader2 className="w-8 h-8 text-indigo-600 animate-spin" />
      </div>
    );
  }
  if (!user) return <Login />;
  return user.role === 'teacher' ? <TeacherApp /> : <StudentApp />;
}
