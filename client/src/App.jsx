import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { useAuth, isManager, isStaff, isFamily } from './lib/auth.jsx';
import { useLang } from './lib/i18n.jsx';
import Layout from './components/Layout.jsx';
import { Loading, Empty } from './components/ui.jsx';
import Login from './pages/Login.jsx';
import Dashboard from './pages/Dashboard.jsx';
import { ShieldAlert } from 'lucide-react';

// Heavier screens load on demand so the first page stays small on slow networks.
const Students = lazy(() => import('./pages/Students.jsx'));
const StudentProfile = lazy(() => import('./pages/StudentProfile.jsx'));
const Attendance = lazy(() => import('./pages/Attendance.jsx'));
const Exams = lazy(() => import('./pages/Exams.jsx'));
const ExamDetail = lazy(() => import('./pages/ExamDetail.jsx'));
const Marksheet = lazy(() => import('./pages/Marksheet.jsx'));
const Fees = lazy(() => import('./pages/Fees.jsx'));
const Receipt = lazy(() => import('./pages/Receipt.jsx'));
const Routine = lazy(() => import('./pages/Routine.jsx'));
const Transport = lazy(() => import('./pages/Transport.jsx'));
const Notices = lazy(() => import('./pages/Notices.jsx'));
const UsersPage = lazy(() => import('./pages/Users.jsx'));
const SettingsPage = lazy(() => import('./pages/Settings.jsx'));
const Child = lazy(() => import('./pages/Child.jsx'));
const Platform = lazy(() => import('./pages/Platform.jsx'));

function Guard({ allow, children }) {
  const { user } = useAuth();
  const { L } = useLang();
  if (!allow(user)) {
    return <Empty icon={ShieldAlert} title={L('Access restricted', 'প্রবেশাধিকার নেই')} text={L('Your role cannot open this page.', 'আপনার ভূমিকায় এই পাতা খোলা যাবে না।')} />;
  }
  return children;
}

export default function App() {
  const { user } = useAuth();
  if (user === undefined) return <Loading />;
  if (!user) {
    return (
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    );
  }
  return (
    <Suspense fallback={<Loading />}>
      <Routes>
        <Route path="/login" element={<Navigate to={user.role === 'superadmin' ? '/platform' : '/'} replace />} />
        {/* Printable documents render without the app chrome. */}
        <Route path="/exams/:id/marksheet/:studentId" element={<Marksheet />} />
        <Route path="/fees/receipt/:id" element={<Receipt />} />
        <Route element={<Layout />}>
          <Route
            index
            element={user.role === 'superadmin' ? <Navigate to="/platform" replace /> : <Dashboard />}
          />
          <Route path="/platform" element={<Guard allow={(u) => u.role === 'superadmin'}><Platform /></Guard>} />
          <Route path="/students" element={<Guard allow={isStaff}><Students /></Guard>} />
          <Route path="/students/:id" element={<Guard allow={isStaff}><StudentProfile /></Guard>} />
          <Route path="/attendance" element={<Guard allow={isStaff}><Attendance /></Guard>} />
          <Route path="/exams" element={<Guard allow={isStaff}><Exams /></Guard>} />
          <Route path="/exams/:id" element={<Guard allow={isStaff}><ExamDetail /></Guard>} />
          <Route path="/fees" element={<Guard allow={isManager}><Fees /></Guard>} />
          <Route path="/routine" element={<Guard allow={isStaff}><Routine /></Guard>} />
          <Route path="/transport" element={<Guard allow={(u) => isManager(u) || isFamily(u)}><Transport /></Guard>} />
          <Route path="/notices" element={<Guard allow={(u) => !!u.school_id}><Notices /></Guard>} />
          <Route path="/users" element={<Guard allow={isManager}><UsersPage /></Guard>} />
          <Route path="/settings" element={<Guard allow={isManager}><SettingsPage /></Guard>} />
          <Route path="/child/:id" element={<Guard allow={isFamily}><Child /></Guard>} />
          <Route path="*" element={<Guard allow={() => false} />} />
        </Route>
      </Routes>
    </Suspense>
  );
}
