import { Database } from 'lucide-react';
import { Link, NavLink } from 'react-router-dom';
import { appName } from '../config/env';
import { navigation } from '../config/navigation';
import { useDatabase } from '../data/DatabaseProvider';

export function Sidebar() {
  const { role, simulationId } = useDatabase();
  return (
    <>
      <Link to="/" className="sidebar-brand" aria-label={appName}>
        <img className="brand-icon" src="/rescueswarm.svg" alt="" width="40" height="40" />
        <span className="sidebar-label"><strong>{appName}</strong><small>Emergency response</small></span>
      </Link>
      <nav aria-label="Main navigation" className="sidebar-nav">
        {navigation.map(({ path, title, icon: Icon }) => (
          <NavLink
            key={path}
            to={path}
            end
            title={title}
            className={({ isActive }) =>
              `sidebar-link${isActive ? ' sidebar-link-active' : ''}`
            }
          >
            <Icon size={18} className="shrink-0" aria-hidden="true" />
            <span className="sidebar-label">{title}</span>
          </NavLink>
        ))}
        {role === 'admin' && !simulationId && <NavLink to="/data-administration" title="Data administration" className={({ isActive }) => `sidebar-link${isActive ? ' sidebar-link-active' : ''}`}><Database size={18} aria-hidden="true" /><span className="sidebar-label">Data administration</span></NavLink>}
      </nav>
      <div className="sidebar-scenario"><span aria-hidden="true" /><div>
        <strong>Hyderabad flood exercise</strong>
        <small>{simulationId ? 'Isolated simulation' : role ? 'Database workspace' : 'Offline demo'}</small>
      </div></div>
    </>
  );
}
