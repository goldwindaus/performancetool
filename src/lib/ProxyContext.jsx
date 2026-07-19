import React, { createContext, useContext, useState } from 'react';

const ProxyContext = createContext(null);

export function ProxyProvider({ children }) {
  const [proxyUser, setProxyUser] = useState(null); // { email, name, role: 'employee'|'owner' }

  return (
    <ProxyContext.Provider value={{ proxyUser, setProxyUser }}>
      {children}
    </ProxyContext.Provider>
  );
}

export function useProxy() {
  return useContext(ProxyContext);
}