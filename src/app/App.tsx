import { lazy, Suspense } from 'react';
import { Link, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { PageHeading } from '../components/PageHeading';
import { WorkspaceErrorBoundary } from '../components/WorkspaceErrorBoundary';
import { navigation } from '../config/navigation';
import { DatabaseProvider } from '../data/DatabaseProvider';
import { RequestsProvider } from '../features/requests/RequestsContext';
import { AppLayout } from '../layout/AppLayout';

const CommandCenter = lazy(() => import('../features/command-center/CommandCenter'));
const DisasterMap = lazy(() => import('../features/disaster-map/DisasterMap'));
const ReliefRequests = lazy(() => import('../features/requests/ReliefRequests'));
const DisasterSimulator = lazy(() => import('../features/simulator/DisasterSimulator'));
const DataAdministration = lazy(() => import('../data/DataAdministration'));
const InventoryManagement = lazy(async () => ({ default: (await import('../features/workspaces/OperationsWorkspaces')).InventoryManagement }));
const FleetManagement = lazy(async () => ({ default: (await import('../features/workspaces/OperationsWorkspaces')).FleetManagement }));
const AgentControlCenter = lazy(async () => ({ default: (await import('../features/workspaces/OperationsWorkspaces')).AgentControlCenter }));
const ReliefOperations = lazy(async () => ({ default: (await import('../features/workspaces/OperationsWorkspaces')).ReliefOperations }));

function WorkspaceContent() {
  const { pathname } = useLocation();
  return <WorkspaceErrorBoundary key={pathname}>
    <Suspense fallback={<p className="empty-state" role="status">Loading workspace…</p>}><Outlet /></Suspense>
  </WorkspaceErrorBoundary>;
}

export function App() {
  return (
    <DatabaseProvider>
      <RequestsProvider>
      <Routes>
        <Route element={<AppLayout />}>
          <Route element={<WorkspaceContent />}>
            <Route index element={<CommandCenter />} />
            <Route path={navigation[1].path} element={<DisasterMap />} />
            <Route path={navigation[2].path} element={<ReliefRequests />} />
            <Route path={navigation[3].path} element={<InventoryManagement />} />
            <Route path={navigation[4].path} element={<FleetManagement />} />
            <Route path={navigation[5].path} element={<AgentControlCenter />} />
            <Route path={navigation[6].path} element={<ReliefOperations />} />
            <Route path={navigation[7].path} element={<DisasterSimulator />} />
            <Route path="/data-administration" element={<DataAdministration />} />
            <Route path="*" element={
              <>
                <PageHeading title="Page not found" description="Check the address or return to the Command Center." />
                <Link to="/" className="text-link">Return to Command Center</Link>
              </>
            } />
          </Route>
        </Route>
      </Routes>
      </RequestsProvider>
    </DatabaseProvider>
  );
}
