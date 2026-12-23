import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useAuth } from './auth/AuthContext';
import type { Role } from './types';
import { AppShell } from './components/AppShell';

const LoginPage = lazy(() => import('./pages/LoginPage').then((m) => ({ default: m.LoginPage })));
const DashboardPage = lazy(() => import('./pages/DashboardPage').then((m) => ({ default: m.DashboardPage })));
const SchoolsPage = lazy(() => import('./pages/SchoolsPage').then((m) => ({ default: m.SchoolsPage })));
const SchoolDetailPage = lazy(() => import('./pages/SchoolsPage').then((m) => ({ default: m.SchoolDetailPage })));
const SchoolFormPage = lazy(() => import('./pages/SchoolsPage').then((m) => ({ default: m.SchoolFormPage })));
const AssessmentsPage = lazy(() => import('./pages/AssessmentsPage').then((m) => ({ default: m.AssessmentsPage })));
const AssessmentFormPage = lazy(() => import('./pages/AssessmentsPage').then((m) => ({ default: m.AssessmentFormPage })));
const RequirementsPage = lazy(() => import('./pages/RequirementsPage').then((m) => ({ default: m.RequirementsPage })));
const RequirementDetailPage = lazy(() => import('./pages/RequirementsPage').then((m) => ({ default: m.RequirementDetailPage })));
const GapAnalysisPage = lazy(() => import('./pages/AnalysisPages').then((m) => ({ default: m.GapAnalysisPage })));
const PriorityPage = lazy(() => import('./pages/AnalysisPages').then((m) => ({ default: m.PriorityPage })));
const ReportsPage = lazy(() => import('./pages/ReportsPage').then((m) => ({ default: m.ReportsPage })));
const UserManagementPage = lazy(() => import('./pages/UserManagementPage').then((m) => ({ default: m.UserManagementPage })));
const FieldCoordinatorTasksPage = lazy(() => import('./pages/FieldCoordinatorTasksPage').then((m) => ({ default: m.FieldCoordinatorTasksPage })));
const AdminTaskManagementPage = lazy(() => import('./pages/AdminTaskManagementPage').then((m) => ({ default: m.AdminTaskManagementPage })));

function PageLoading() {
  return <main className="min-h-screen flex items-center justify-center bg-[#f4f6f9] text-[#6b7c93] text-sm" aria-live="polite">Loading page…</main>;
}

function Protected({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading)
    return (
      <main className="min-h-screen flex items-center justify-center bg-[#f4f6f9] text-[#6b7c93] text-sm" aria-live="polite">
        Verifying your session…
      </main>
    );
  return user ? <>{children}</> : <Navigate to="/login" replace state={{ from: location.pathname }} />;
}

function AdminOnly({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  return user?.role === 'ADMIN' ? <>{children}</> : <Navigate to="/dashboard" replace />;
}

function RoleOnly({ children, roles }: { children: React.ReactNode; roles: Role[] }) {
  const { user } = useAuth();
  return user && roles.includes(user.role) ? <>{children}</> : <Navigate to="/dashboard" replace />;
}

function defaultLandingForRole(role: Role): string {
  if (role === 'NGO') return '/priorities';
  if (role === 'SCHOOL') return '/schools';
  if (role === 'FIELD_COORDINATOR') return '/assessments';
  return '/dashboard';
}

export function App() {
  const { user } = useAuth();
  return (
    <Suspense fallback={<PageLoading />}>
    <Routes>
      <Route path="/login" element={user ? <Navigate to={defaultLandingForRole(user.role)} replace /> : <LoginPage />} />
      <Route element={<Protected><AppShell /></Protected>}>
        <Route path="/" element={<Navigate to="/dashboard" replace />} />
        <Route path="/dashboard" element={<DashboardPage />} />
        <Route path="/schools" element={<SchoolsPage />} />
        <Route path="/schools/new" element={<RoleOnly roles={['SCHOOL', 'ADMIN']}><SchoolFormPage /></RoleOnly>} />
        <Route path="/schools/:id" element={<RoleOnly roles={['SCHOOL','ADMIN','FIELD_COORDINATOR']}><SchoolDetailPage /></RoleOnly>} />
        <Route path="/schools/:id/edit" element={<RoleOnly roles={['SCHOOL','ADMIN']}><SchoolFormPage /></RoleOnly>} />
        <Route path="/assessments" element={<AssessmentsPage />} />
        <Route path="/assessments/new" element={<RoleOnly roles={['SCHOOL','FIELD_COORDINATOR']}><AssessmentFormPage /></RoleOnly>} />
        <Route path="/requirements" element={<RequirementsPage />} />
        <Route path="/requirements/:id" element={<RequirementDetailPage />} />
        <Route path="/gap-analysis" element={<RoleOnly roles={['SCHOOL','ADMIN']}><GapAnalysisPage /></RoleOnly>} />
        <Route path="/priorities" element={<PriorityPage />} />
        <Route path="/reports" element={<ReportsPage />} />
        <Route path="/users" element={<AdminOnly><UserManagementPage /></AdminOnly>} />
        <Route path="/tasks" element={<RoleOnly roles={['FIELD_COORDINATOR']}><FieldCoordinatorTasksPage /></RoleOnly>} />
        <Route path="/admin/tasks" element={<AdminOnly><AdminTaskManagementPage /></AdminOnly>} />
      </Route>
      <Route path="*" element={<Navigate to={user ? '/dashboard' : '/login'} replace />} />
    </Routes>
    </Suspense>
  );
}
