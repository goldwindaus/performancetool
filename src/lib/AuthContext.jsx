import React, { createContext, useState, useContext, useEffect } from 'react';
import { apiClient } from '@/api/apiClient';

const AuthContext = createContext();

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [isLoadingAuth, setIsLoadingAuth] = useState(true);
  const [authError, setAuthError] = useState(null);

  useEffect(() => {
    const token = localStorage.getItem('local_access_token');
    if (!token) {
      setIsLoadingAuth(false);
      return;
    }
    apiClient.auth.me()
      .then(u => {
        setUser(u);
        setIsAuthenticated(true);
      })
      .catch(() => {
        localStorage.removeItem('local_access_token');
        setAuthError({ type: 'auth_required', message: 'Session expired' });
      })
      .finally(() => setIsLoadingAuth(false));
  }, []);

  const logout = () => {
    setUser(null);
    setIsAuthenticated(false);
    apiClient.auth.logout();
  };

  const navigateToLogin = () => {
    apiClient.auth.redirectToLogin();
  };

  // Called by the Login page after a successful login
  const onLoginSuccess = (userData) => {
    setUser(userData);
    setIsAuthenticated(true);
    setAuthError(null);
  };

  return (
    <AuthContext.Provider value={{
      user,
      isAuthenticated,
      isLoadingAuth,
      isLoadingPublicSettings: false,
      authError,
      appPublicSettings: null,
      logout,
      navigateToLogin,
      onLoginSuccess,
      checkAppState: () => {},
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
