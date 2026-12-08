import { BarChart3, BookOpen, ClipboardList, FlaskConical, Settings as SettingsIcon, Users } from 'lucide-react';
import { Shell, type Tab } from '../../components/Shell';
import { useRoute } from '../../lib/router';
import { Assignments } from './Assignments';
import { Pilot } from './Pilot';
import { Results } from './Results';
import { Settings } from './Settings';
import { Students } from './Students';
import { TextDetail } from './TextDetail';
import { Texts } from './Texts';

const TABS: Tab[] = [
  { path: '/t/texts', label: '원문', icon: <BookOpen className="w-4 h-4" /> },
  { path: '/t/assignments', label: '과제', icon: <ClipboardList className="w-4 h-4" /> },
  { path: '/t/results', label: '결과', icon: <BarChart3 className="w-4 h-4" /> },
  { path: '/t/students', label: '학생', icon: <Users className="w-4 h-4" /> },
  { path: '/t/pilot', label: '시범 평가', icon: <FlaskConical className="w-4 h-4" /> },
  { path: '/t/settings', label: '설정', icon: <SettingsIcon className="w-4 h-4" /> },
];

export function TeacherApp() {
  const route = useRoute();
  const section = route[1] ?? 'texts';
  return (
    <Shell tabs={TABS} active={`/t/${section}`} subtitle="원문 등록 · 과제 배정 · 학생별 발음 분석">
      {section === 'texts' && (route[2] ? <TextDetail key={route[2]} textId={route[2]} /> : <Texts />)}
      {section === 'assignments' && <Assignments />}
      {section === 'results' && <Results assignmentId={route[2]} studentId={route[3]} />}
      {section === 'students' && <Students />}
      {section === 'pilot' && <Pilot sub={route[2]} logId={route[3]} />}
      {section === 'settings' && <Settings />}
    </Shell>
  );
}
