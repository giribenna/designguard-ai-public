import { useEffect } from 'react';
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Shell } from './components/Shell';
import { Spinner } from './components/ui';
import { useStore } from './lib/store';
import AuditHome from './pages/AuditHome';
import AuditNew from './pages/AuditNew';
import AuditResults from './pages/AuditResults';
import CompareHome from './pages/CompareHome';
import CompareNew from './pages/CompareNew';
import CompareResults from './pages/CompareResults';
import Dashboard from './pages/Dashboard';
import Guidelines from './pages/Guidelines';
import Help from './pages/Help';
import { AuditHistory, ComparisonHistory } from './pages/History';
import Projects, { ProjectDetail } from './pages/Projects';
import Reports from './pages/Reports';
import Settings from './pages/Settings';
import UsabilityHome from './pages/UsabilityHome';
import UsabilityNew from './pages/UsabilityNew';
import UsabilityResults from './pages/UsabilityResults';
import Welcome from './pages/Welcome';

function useTheme() {
  const theme = useStore((s) => s.settings.theme);
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => document.documentElement.classList.toggle('dark', theme === 'dark' || (theme === 'system' && mq.matches));
    apply(); mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [theme]);
}

function Root() {
  const s = useStore((x) => x.settings);
  if (!s.onboarded) return <Navigate to="/welcome" replace />;
  return <Navigate to={s.lastWorkspace === 'audit' ? '/audit' : s.lastWorkspace === 'compare' ? '/compare' : s.lastWorkspace === 'usability' ? '/usability' : '/dashboard'} replace />;
}

export default function App() {
  useTheme();
  const loaded = useStore((s) => s.loaded);
  if (!loaded) return <div className="flex h-full items-center justify-center"><Spinner label="Loading your workspace…" /></div>;
  return (
    <HashRouter>
      <Routes>
        <Route path="/" element={<Root />} />
        <Route path="/welcome" element={<Welcome />} />
        <Route element={<Shell />}>
          <Route path="/dashboard" element={<Dashboard />} />
          <Route path="/audit" element={<AuditHome />} />
          <Route path="/audit/new" element={<AuditNew />} />
          <Route path="/audit/:id" element={<AuditResults />} />
          <Route path="/compare" element={<CompareHome />} />
          <Route path="/compare/new" element={<CompareNew />} />
          <Route path="/compare/:id" element={<CompareResults />} />
          <Route path="/usability" element={<UsabilityHome />} />
          <Route path="/usability/new" element={<UsabilityNew />} />
          <Route path="/usability/:id" element={<UsabilityResults />} />
          <Route path="/projects" element={<Projects />} />
          <Route path="/projects/:id" element={<ProjectDetail />} />
          <Route path="/guidelines" element={<Guidelines />} />
          <Route path="/history/audits" element={<AuditHistory />} />
          <Route path="/history/comparisons" element={<ComparisonHistory />} />
          <Route path="/reports" element={<Reports />} />
          <Route path="/help" element={<Help />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="*" element={<div className="py-20 text-center"><h1 className="text-xl font-semibold">Page not found</h1><a className="mt-2 inline-block text-blue-700 underline dark:text-blue-400" href="#/dashboard">Go to dashboard</a></div>} />
        </Route>
      </Routes>
    </HashRouter>
  );
}
