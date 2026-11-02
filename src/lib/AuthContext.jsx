import React, { createContext, useState, useContext, useEffect } from 'react';
import { apiClient } from '@/api/apiClient';

const AuthContext = createContext();

export const AuthProvider = ({ msal, scope, children }) => {
  const [user, setUser] = useState(null);
  const [isLoadingAuth, setIsLoadingAuth] = useState(true);
  const [authError, setAuthError] = useState(null);

  useEffect(() => {
    if (!msal.getActiveAccount()) {
      msal.loginRedirect({ scopes: [scope] });
      return;
    }
    apiClient.auth.me()
      .then(setUser)
      .catch(err => setAuthError({
        type: err.status === 403 ? 'not_provisioned' : 'auth_failed',
        message: err.message,
      }))
      .finally(() => setIsLoadingAuth(false));
  }, [msal, scope]);

  const logout = () => {
    msal.logoutRedirect({ account: msal.getActiveAccount() });
  };

  return (
    <AuthContext.Provider value={{
      user,
      isAuthenticated: !!user,
      isLoadingAuth,
      authError,
      logout,
    }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within an AuthProvider');
  return context;
};
