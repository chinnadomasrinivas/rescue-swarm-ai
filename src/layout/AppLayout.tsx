import { Bell, MapPin, Menu, PanelLeftClose, PanelLeftOpen, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, Outlet, useLocation } from 'react-router-dom';
import { Badge } from '../components/Badge';
import { appName } from '../config/env';
import { navigation } from '../config/navigation';
import { SignOut, useDatabase } from '../data/DatabaseProvider';
import { Sidebar } from './Sidebar';
import { AlertList } from '../features/command-center/ResponsePanels';

export function AppLayout() {
  const location = useLocation();
  const { role, simulationId, selectSimulation } = useDatabase();
  const page = navigation.find(({ path }) => path === location.pathname);
  const pageTitle = page?.title ?? (location.pathname === '/data-administration' ? 'Data administration' : 'Page not found');
  const drawer = useRef<HTMLDialogElement>(null);
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    const desktop = window.matchMedia('(min-width: 64rem)');
    const closeOnDesktop = (event: MediaQueryListEvent) => {
      if (event.matches && drawer.current?.open) drawer.current.close();
    };
    desktop.addEventListener('change', closeOnDesktop);
    return () => desktop.removeEventListener('change', closeOnDesktop);
  }, []);

  return (
    <div className={`app-shell${collapsed ? ' app-shell-collapsed' : ''}`}>
      <a href="#main-content" className="sr-only focus:not-sr-only focus:absolute focus:z-20 focus:bg-white focus:p-3">
        Skip to content
      </a>
      <aside className="desktop-sidebar">
        <Sidebar />
      </aside>
      <div className="min-w-0">
        <header className="app-header">
          <div className="flex items-center gap-3">
            <button type="button" className="icon-button desktop-nav-toggle"
              title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              aria-pressed={collapsed} onClick={() => setCollapsed(!collapsed)}>
              {collapsed ? <PanelLeftOpen size={17} /> : <PanelLeftClose size={17} />}
            </button>
            <button
              type="button"
              className="icon-button lg:hidden"
              aria-label="Open navigation"
              aria-haspopup="dialog"
              onClick={() => drawer.current?.showModal()}
            >
              <Menu size={20} aria-hidden="true" />
            </button>
            <Link to="/" className="font-semibold lg:hidden">{appName}</Link>
            <span className="hidden text-sm text-slate-500 lg:inline">Operations workspace <span className="mx-2" aria-hidden="true">/</span> <strong className="text-slate-800">{pageTitle}</strong></span>
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2 sm:gap-4">
            <span className="hidden items-center gap-1.5 text-xs font-medium text-slate-600 sm:flex"><MapPin size={15} aria-hidden="true" /> Hyderabad, Telangana</span>
            <Badge tone={role ? 'success' : 'warning'}>{role ? 'Connected' : 'Offline demo'}</Badge>
            <details className="notification-menu">
              <summary className="icon-button" title="Emergency notifications" aria-label="Emergency notifications"><Bell size={17} /></summary>
              <div className="notification-panel">
                <h2>Emergency notifications</h2>
                <p>Updates from the exercise</p>
                <AlertList />
                <Link className="text-link mt-3" to="/relief-operations" onClick={(event) => event.currentTarget.closest('details')?.removeAttribute('open')}>Open relief operations</Link>
              </div>
            </details>
            {role && <SignOut />}
          </div>
        </header>
        {simulationId && <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-950 sm:px-8">
          <span><strong>Simulation workspace</strong> · Isolated exercise records</span>
          <button type="button" className="text-link" onClick={() => selectSimulation(null)}>Return to operational workspace</button>
        </div>}
        <dialog
          key={location.key}
          ref={drawer}
          aria-label="Navigation"
          className="mobile-sidebar lg:hidden"
        >
          <button
            type="button"
            className="absolute right-3 top-3 rounded-lg p-2 hover:bg-white/10"
            aria-label="Close navigation"
            onClick={() => drawer.current?.close()}
          >
            <X size={20} aria-hidden="true" />
          </button>
          <Sidebar />
        </dialog>
        <main id="main-content" tabIndex={-1} className="app-main">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
