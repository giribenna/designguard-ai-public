import { Bell, BookOpen, Coffee, ClipboardCheck, Columns2, FileText, FolderKanban, History, LayoutDashboard, LifeBuoy, Menu, Monitor, Moon, Search, Settings as SettingsIcon, ShieldCheck, Sun, X, GitCompareArrows, Gauge } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useOnline } from '../lib/connectivity';
import { allGuidelines, clearNotifications, markNotificationsRead, updateSettings, useStore } from '../lib/store';
import { cx, fmtRel } from '../lib/util';

const NAV = [
  { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/audit', label: 'Design Audit', icon: ClipboardCheck, ws: 'audit' as const },
  { to: '/compare', label: 'Design Comparison Studio', icon: GitCompareArrows, ws: 'compare' as const },
  { to: '/usability', label: 'Usability Check', icon: Gauge, ws: 'usability' as const },
  { to: '/projects', label: 'My Projects', icon: FolderKanban },
  { to: '/guidelines', label: 'Guideline Library', icon: BookOpen },
  { to: '/history/audits', label: 'Audit History', icon: History },
  { to: '/history/comparisons', label: 'Comparison History', icon: Columns2 },
  { to: '/reports', label: 'Reports', icon: FileText },
  { to: '/help', label: 'Help Centre', icon: LifeBuoy },
  { to: '/settings', label: 'Settings', icon: SettingsIcon },
];

function usePopover() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const click = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', click); document.addEventListener('keydown', key);
    return () => { document.removeEventListener('mousedown', click); document.removeEventListener('keydown', key); };
  }, [open]);
  return { open, setOpen, ref };
}

export function ConnectivityIndicator({ compact }: { compact?: boolean }) {
  const online = useOnline();
  const p = usePopover();
  return (
    <div className="relative" ref={p.ref}>
      <button type="button" onClick={() => p.setOpen(!p.open)} aria-expanded={p.open} aria-haspopup="dialog"
        className="flex items-center gap-2 rounded-md border border-slate-300 px-2.5 py-1.5 text-xs font-medium hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800">
        <span className={cx('size-2 rounded-full', online ? 'bg-green-600' : 'bg-slate-500')} aria-hidden />
        <span className={compact ? 'sr-only sm:not-sr-only' : ''}>{online ? 'Online' : 'Offline'}</span>
        <span className="sr-only">— works offline, details</span>
      </button>
      {p.open && (
        <div role="dialog" aria-label="Offline status" className="absolute right-0 z-40 mt-2 w-80 rounded-lg border border-slate-200 bg-white p-4 text-sm shadow-lg dark:border-slate-700 dark:bg-slate-900">
          <div className="mb-2 font-semibold">{online ? 'Online' : 'Offline'} — everything works</div>
          <p className="muted text-xs">DesignGuard runs entirely on this device. It never uploads your designs, needs no account and no internet connection. Your work is saved in this browser.</p>
          <div className="mt-3 text-right"><Link to="/help#connectivity" onClick={() => p.setOpen(false)} className="text-xs font-medium text-blue-700 hover:underline dark:text-blue-400">How your data is stored</Link></div>
        </div>
      )}
    </div>
  );
}

function ThemeSwitcher() {
  const theme = useStore((s) => s.settings.theme);
  const next = theme === 'light' ? 'dark' : theme === 'dark' ? 'system' : 'light';
  const Icon = theme === 'light' ? Sun : theme === 'dark' ? Moon : Monitor;
  return (
    <button type="button" onClick={() => updateSettings({ theme: next })} className="rounded-md p-2 hover:bg-slate-100 dark:hover:bg-slate-800" aria-label={`Theme: ${theme}. Switch to ${next}`} title={`Theme: ${theme}`}>
      <Icon className="size-4" aria-hidden />
    </button>
  );
}

function Notifications() {
  const ns = useStore((s) => s.notifications);
  const unread = ns.filter((n) => !n.read).length;
  const p = usePopover();
  const nav = useNavigate();
  return (
    <div className="relative" ref={p.ref}>
      <button type="button" onClick={() => { p.setOpen(!p.open); }} aria-expanded={p.open} className="relative rounded-md p-2 hover:bg-slate-100 dark:hover:bg-slate-800" aria-label={`Notifications${unread ? `, ${unread} unread` : ''}`}>
        <Bell className="size-4" aria-hidden />
        {unread > 0 && <span className="absolute top-1 right-1 flex size-4 items-center justify-center rounded-full bg-red-600 text-[10px] font-bold text-white" aria-hidden>{unread > 9 ? '9+' : unread}</span>}
      </button>
      {p.open && (
        <div role="dialog" aria-label="Notifications" className="absolute right-0 z-40 mt-2 w-80 rounded-lg border border-slate-200 bg-white shadow-lg dark:border-slate-700 dark:bg-slate-900">
          <div className="flex items-center justify-between border-b border-slate-200 px-4 py-2 dark:border-slate-800">
            <span className="text-sm font-semibold">Notifications</span>
            <div className="flex gap-3 text-xs">
              <button type="button" className="font-medium text-blue-700 hover:underline dark:text-blue-400" onClick={() => markNotificationsRead()}>Mark all read</button>
              <button type="button" className="muted hover:underline" onClick={() => clearNotifications()}>Clear</button>
            </div>
          </div>
          <ul className="max-h-96 overflow-y-auto">
            {ns.length === 0 && <li className="muted px-4 py-6 text-center text-sm">You're all caught up.</li>}
            {ns.map((n) => (
              <li key={n.id}>
                <button type="button" onClick={() => { if (n.link) nav(n.link); p.setOpen(false); markNotificationsRead(); }} className={cx('block w-full px-4 py-2.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800', !n.read && 'bg-blue-50/60 dark:bg-blue-950/30')}>
                  <div className="flex items-center gap-2 text-sm font-medium"><span className={cx('size-1.5 rounded-full', n.kind === 'error' ? 'bg-red-600' : n.kind === 'success' ? 'bg-green-600' : 'bg-blue-600')} aria-hidden />{n.title}</div>
                  <div className="muted mt-0.5 line-clamp-2 text-xs">{n.body}</div>
                  <div className="mt-0.5 text-[11px] text-slate-500">{fmtRel(n.at)}</div>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function GlobalSearch() {
  const s = useStore((x) => x);
  const [q, setQ] = useState('');
  const p = usePopover();
  const nav = useNavigate();
  const results = useMemo(() => {
    const t = q.trim().toLowerCase(); if (t.length < 2) return [];
    const hit = (...xs: string[]) => xs.some((x) => x?.toLowerCase().includes(t));
    return [
      ...s.projects.filter((x) => hit(x.name, x.description)).map((x) => ({ k: 'Project', label: x.name, to: `/projects/${x.id}` })),
      ...s.audits.filter((x) => hit(x.name, x.description)).map((x) => ({ k: 'Audit', label: x.name, to: x.status === 'draft' ? `/audit/new?draft=${x.id}` : `/audit/${x.id}` })),
      ...s.comparisons.filter((x) => hit(x.name, x.description)).map((x) => ({ k: 'Comparison', label: x.name, to: x.status === 'draft' ? `/compare/new?draft=${x.id}` : `/compare/${x.id}` })),
      ...s.usability.filter((x) => hit(x.name, x.description, x.task)).map((x) => ({ k: 'Usability check', label: x.name, to: x.status === 'draft' ? `/usability/new?draft=${x.id}` : `/usability/${x.id}` })),
      ...allGuidelines(s).filter((x) => hit(x.name, x.description)).slice(0, 8).map((x) => ({ k: x.source === 'generic' ? 'Generic guideline' : 'Org guideline', label: x.name, to: `/guidelines?focus=${encodeURIComponent(x.id)}` })),
      ...s.reports.filter((x) => hit(x.title)).map((x) => ({ k: 'Report', label: x.title, to: '/reports' })),
    ].slice(0, 20);
  }, [q, s]);
  return (
    <div className="relative w-full max-w-md" ref={p.ref}>
      <label htmlFor="global-search" className="sr-only">Search projects, audits, comparisons, guidelines and reports</label>
      <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-slate-500" aria-hidden />
      <input id="global-search" type="search" value={q} placeholder="Search…" autoComplete="off" role="combobox" aria-expanded={p.open && results.length > 0} aria-controls="search-results"
        onChange={(e) => { setQ(e.target.value); p.setOpen(true); }} onFocus={() => p.setOpen(true)}
        onKeyDown={(e) => { if (e.key === 'ArrowDown') { e.preventDefault(); (document.querySelector('#search-results a') as HTMLElement | null)?.focus(); } }}
        className="input py-1.5 pl-8" />
      {p.open && q.trim().length >= 2 && (
        <div id="search-results" className="absolute z-40 mt-1 w-full rounded-lg border border-slate-200 bg-white py-1 shadow-lg dark:border-slate-700 dark:bg-slate-900">
          {results.length === 0 ? <div className="muted px-3 py-3 text-sm">No matches for “{q}”.</div> : (
            <ul>
              {results.map((r, i) => (
                <li key={i}><Link to={r.to} onClick={() => { p.setOpen(false); setQ(''); }}
                  onKeyDown={(e) => { if (e.key === 'ArrowDown') { e.preventDefault(); ((e.currentTarget.parentElement?.nextElementSibling?.firstChild) as HTMLElement | null)?.focus(); } if (e.key === 'ArrowUp') { e.preventDefault(); ((e.currentTarget.parentElement?.previousElementSibling?.firstChild) as HTMLElement | null)?.focus() ?? document.getElementById('global-search')?.focus(); } }}
                  className="flex items-center justify-between gap-3 px-3 py-2 text-sm hover:bg-slate-50 focus:bg-slate-100 dark:hover:bg-slate-800 dark:focus:bg-slate-800" onMouseDown={() => nav(r.to)}>
                  <span className="truncate">{r.label}</span><span className="muted shrink-0 text-xs">{r.k}</span></Link></li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

function UserMenu() {
  const name = useStore((s) => s.settings.displayName);
  const p = usePopover();
  const initials = name.split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase() || 'U';
  return (
    <div className="relative" ref={p.ref}>
      <button type="button" onClick={() => p.setOpen(!p.open)} aria-expanded={p.open} aria-label={`Account menu for ${name}`} className="flex size-8 items-center justify-center rounded-full bg-slate-800 text-xs font-semibold text-white dark:bg-slate-200 dark:text-slate-900">{initials}</button>
      {p.open && (
        <div className="absolute right-0 z-40 mt-2 w-56 rounded-lg border border-slate-200 bg-white py-1 text-sm shadow-lg dark:border-slate-700 dark:bg-slate-900">
          <div className="border-b border-slate-200 px-3 py-2 dark:border-slate-800"><div className="font-medium">{name}</div><div className="muted text-xs">Local profile</div></div>
          {[['/settings', 'Profile & settings'], ['/welcome', 'Switch workspace'], ['/help', 'Help Centre']].map(([to, l]) => (
            <Link key={to} to={to} onClick={() => p.setOpen(false)} className="block px-3 py-2 hover:bg-slate-50 dark:hover:bg-slate-800">{l}</Link>
          ))}
        </div>
      )}
    </div>
  );
}

function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const loc = useLocation();
  const activeWs = loc.pathname.startsWith('/audit') ? 'audit' : loc.pathname.startsWith('/compare') ? 'compare' : loc.pathname.startsWith('/usability') ? 'usability' : null;
  return (
    <nav aria-label="Main" className="flex h-full flex-col">
      <Link to="/dashboard" onClick={onNavigate} className="flex items-center gap-2 px-4 py-4">
        <span className="flex size-8 items-center justify-center rounded-lg bg-blue-700 text-white"><ShieldCheck className="size-5" aria-hidden /></span>
        <span className="font-semibold tracking-tight">DesignGuard</span>
      </Link>
      <ul className="flex-1 space-y-0.5 overflow-y-auto px-2 pb-4">
        {NAV.map(({ to, label, icon: Icon, ws }) => (
          <li key={to}>
            <NavLink to={to} onClick={onNavigate} className={({ isActive }) => {
              const act = isActive || (ws && activeWs === ws);
              return cx('flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium',
                act ? (ws === 'compare' ? 'bg-violet-100 text-violet-900 dark:bg-violet-950 dark:text-violet-100' : ws === 'usability' ? 'bg-teal-100 text-teal-900 dark:bg-teal-950 dark:text-teal-100' : ws === 'audit' ? 'bg-blue-100 text-blue-900 dark:bg-blue-950 dark:text-blue-100' : 'bg-slate-200/70 text-slate-900 dark:bg-slate-800 dark:text-white') : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800/60');
            }}>
              <Icon className="size-4 shrink-0" aria-hidden />{label}
              {ws && activeWs === ws && <span className="ml-auto text-[10px] font-semibold tracking-wide uppercase opacity-80">Active</span>}
            </NavLink>
          </li>
        ))}
      </ul>
      <div className="border-t border-slate-200 px-4 py-3 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
        <p>Made this for fun.</p>
        <button type="button" onClick={() => { onNavigate?.(); window.CoffeeNudge?.open(); }} className="mt-1 inline-flex items-center gap-1.5 rounded font-semibold text-slate-700 underline decoration-slate-300 underline-offset-4 hover:decoration-current dark:text-slate-200 dark:decoration-slate-600">
          <Coffee className="size-3.5" aria-hidden />Buy me a coffee
        </button>
      </div>
    </nav>
  );
}

export function Shell({ children }: { children?: ReactNode }) {
  const [drawer, setDrawer] = useState(false);
  const loc = useLocation();
  const ws = loc.pathname.startsWith('/audit') ? 'audit' : loc.pathname.startsWith('/compare') ? 'compare' : loc.pathname.startsWith('/usability') ? 'usability' : null;
  useEffect(() => { if (ws) updateSettings({ lastWorkspace: ws }); }, [ws]);
  useEffect(() => { setDrawer(false); document.getElementById('main')?.focus({ preventScroll: true }); window.scrollTo(0, 0); }, [loc.pathname]);
  return (
    <div className="min-h-full lg:pl-64">
      <a href="#main" className="sr-only z-50 rounded bg-white px-3 py-2 focus:not-sr-only focus:fixed focus:top-2 focus:left-2">Skip to content</a>
      <aside className="fixed inset-y-0 left-0 hidden w-64 border-r border-slate-200 bg-white lg:block dark:border-slate-800 dark:bg-slate-900"><Sidebar /></aside>
      {drawer && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Navigation">
          <div className="absolute inset-0 bg-slate-950/50" onClick={() => setDrawer(false)} />
          <aside className="absolute inset-y-0 left-0 w-72 bg-white shadow-xl dark:bg-slate-900">
            <button type="button" onClick={() => setDrawer(false)} className="absolute top-4 right-3 rounded p-1 hover:bg-slate-100 dark:hover:bg-slate-800" aria-label="Close navigation"><X className="size-5" /></button>
            <Sidebar onNavigate={() => setDrawer(false)} />
          </aside>
        </div>
      )}
      <header className="sticky top-0 z-30 flex items-center gap-3 border-b border-slate-200 bg-white/90 px-4 py-2.5 backdrop-blur dark:border-slate-800 dark:bg-slate-900/90">
        <button type="button" className="rounded p-1.5 hover:bg-slate-100 lg:hidden dark:hover:bg-slate-800" onClick={() => setDrawer(true)} aria-label="Open navigation"><Menu className="size-5" /></button>
        {ws && <span className={cx('hidden rounded-full px-2.5 py-1 text-xs font-semibold md:inline-block', ws === 'audit' ? 'bg-blue-100 text-blue-900 dark:bg-blue-950 dark:text-blue-200' : ws === 'usability' ? 'bg-teal-100 text-teal-900 dark:bg-teal-950 dark:text-teal-200' : 'bg-violet-100 text-violet-900 dark:bg-violet-950 dark:text-violet-200')}>{ws === 'audit' ? 'Design Audit workspace' : ws === 'usability' ? 'Usability Check workspace' : 'Design Comparison Studio'}</span>}
        <div className="flex flex-1 justify-center"><GlobalSearch /></div>
        <div className="flex items-center gap-1.5">
          <ConnectivityIndicator compact />
          <ThemeSwitcher />
          <Notifications />
          <UserMenu />
        </div>
      </header>
      <main id="main" tabIndex={-1} className="mx-auto max-w-[1400px] px-4 py-6 outline-none sm:px-6 lg:px-8">
        {children ?? <Outlet />}
      </main>
    </div>
  );
}
