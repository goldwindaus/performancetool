import { Toaster } from "@/components/ui/toaster"
import { QueryClientProvider } from '@tanstack/react-query'
import { queryClientInstance } from '@/lib/query-client'
import { BrowserRouter as Router, Route, Routes } from 'react-router-dom';
import PageNotFound from './lib/PageNotFound';
import { AuthProvider, useAuth } from '@/lib/AuthContext';
import { ProxyProvider } from '@/lib/ProxyContext';
import AppLayout from '@/components/layout/AppLayout';
import Login from '@/pages/Login';
import Dashboard from '@/pages/Dashboard';
import Projects from '@/pages/Projects';
import Employees from '@/pages/Employees';
import FTEAllocation from '@/pages/FTEAllocation';
import PerformancePlans from '@/pages/PerformancePlans';
import PlanDetail from '@/pages/PlanDetail';
import Approvals from '@/pages/Approvals';
import FTEActuals from '@/pages/FTEActuals';
import FTEApprovals from '@/pages/FTEApprovals';

const AuthenticatedApp = () => {
  const { isLoadingAuth, isAuthenticated, navigateToLogin } = useAuth();

  if (isLoadingAuth) {
    return (
      <div className="fixed inset-0 flex items-center justify-center">
        <div className="w-8 h-8 border-4 border-slate-200 border-t-slate-800 rounded-full animate-spin"></div>
      </div>
    );
  }

  if (!isAuthenticated) {
    navigateToLogin();
    return null;
  }

  return (
    <Routes>
      <Route element={<AppLayout />}>
        <Route path="/" element={<Dashboard />} />
        <Route path="/projects" element={<Projects />} />
        <Route path="/employees" element={<Employees />} />
        <Route path="/fte-allocation" element={<FTEAllocation />} />
        <Route path="/performance-plans" element={<PerformancePlans />} />
        <Route path="/performance-plans/:planId" element={<PlanDetail />} />
        <Route path="/approvals" element={<Approvals />} />
        <Route path="/fte-actuals" element={<FTEActuals />} />
        <Route path="/fte-approvals" element={<FTEApprovals />} />
      </Route>
      <Route path="*" element={<PageNotFound />} />
    </Routes>
  );
};


function App() {
  return (
    <AuthProvider>
      <ProxyProvider>
        <QueryClientProvider client={queryClientInstance}>
          <Router>
            <Routes>
              <Route path="/login" element={<Login />} />
              <Route path="/*" element={<AuthenticatedApp />} />
            </Routes>
          </Router>
          <Toaster />
        </QueryClientProvider>
      </ProxyProvider>
    </AuthProvider>
  );
}

export default App