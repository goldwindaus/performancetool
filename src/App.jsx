import { Toaster } from "@/components/ui/toaster"
import { Toaster as SonnerToaster } from "@/components/ui/sonner"
import { QueryClientProvider } from '@tanstack/react-query'
import { queryClientInstance } from '@/lib/query-client'
import { BrowserRouter as Router, Route, Routes } from 'react-router-dom';
import PageNotFound from './lib/PageNotFound';
import { AuthProvider, useAuth } from '@/lib/AuthContext';
import { ProxyProvider } from '@/lib/ProxyContext';
import AppLayout from '@/components/layout/AppLayout';
import SignInMessage from '@/lib/SignInMessage';
import Dashboard from '@/pages/Dashboard';
import Projects from '@/pages/Projects';
import Employees from '@/pages/Employees';
import Departments from '@/pages/Departments';
import ReferenceData from '@/pages/ReferenceData';
import AuditLog from '@/pages/AuditLog';
import FTEAllocation from '@/pages/FTEAllocation';
import PerformancePlans from '@/pages/PerformancePlans';
import PlanDetail from '@/pages/PlanDetail';
import Approvals from '@/pages/Approvals';
import BudgetOwnerPortal from '@/pages/BudgetOwnerPortal';
import FTEActuals from '@/pages/FTEActuals';
import FTEApprovals from '@/pages/FTEApprovals';

const AuthenticatedApp = () => {
  const { isLoadingAuth, isAuthenticated, authError, logout } = useAuth();

  if (authError) {
    return authError.type === 'not_provisioned'
      ? <SignInMessage title="No access yet" message="Your Microsoft 365 account has not been given access to this application. Ask the application administrator to add you." onSignOut={logout} />
      : <SignInMessage title="Sign-in failed" message={authError.message} onSignOut={logout} />;
  }

  if (isLoadingAuth || !isAuthenticated) {
    return (
      <div className="fixed inset-0 flex items-center justify-center">
        <div className="w-8 h-8 border-4 border-slate-200 border-t-slate-800 rounded-full animate-spin"></div>
      </div>
    );
  }

  return (
    <Routes>
      <Route element={<AppLayout />}>
        <Route path="/" element={<Dashboard />} />
        <Route path="/projects" element={<Projects />} />
        <Route path="/employees" element={<Employees />} />
        <Route path="/departments" element={<Departments />} />
        <Route path="/reference-data" element={<ReferenceData />} />
        <Route path="/audit-log" element={<AuditLog />} />
        <Route path="/fte-allocation" element={<FTEAllocation />} />
        <Route path="/performance-plans" element={<PerformancePlans />} />
        <Route path="/performance-plans/:planId" element={<PlanDetail />} />
        <Route path="/approvals" element={<Approvals />} />
        <Route path="/budget-owner" element={<BudgetOwnerPortal />} />
        <Route path="/fte-actuals" element={<FTEActuals />} />
        <Route path="/fte-approvals" element={<FTEApprovals />} />
      </Route>
      <Route path="*" element={<PageNotFound />} />
    </Routes>
  );
};


function App({ msal, scope }) {
  return (
    <AuthProvider msal={msal} scope={scope}>
      <ProxyProvider>
        <QueryClientProvider client={queryClientInstance}>
          <Router>
            <AuthenticatedApp />
          </Router>
          <Toaster />
          {/* Every page reports through sonner's toast(); its outlet was never mounted, so those messages did not show. */}
          <SonnerToaster position="top-right" richColors />
        </QueryClientProvider>
      </ProxyProvider>
    </AuthProvider>
  );
}

export default App