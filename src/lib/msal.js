import { PublicClientApplication, InteractionRequiredAuthError } from '@azure/msal-browser';

// Tenant and client IDs come from the API, so one build serves dev, test and production.
export async function createMsal() {
  const res = await fetch('/api/auth/config');
  if (!res.ok) throw new Error('Microsoft 365 sign-in is not configured for this environment.');
  const cfg = await res.json();
  // Local development on the Vite dev server only (decision 36): an embedded preview browser cannot follow
  // the Microsoft 365 redirect, so a real Entra access token for this API, placed in sessionStorage as
  // 'epmt.devToken', stands in for MSAL. The server validates it like any other token. import.meta.env.DEV
  // is false in every build, so this branch is not in what is deployed.
  if (import.meta.env.DEV && sessionStorage.getItem('epmt.devToken')) {
    const token = sessionStorage.getItem('epmt.devToken');
    const devMsal = {
      getActiveAccount: () => ({ username: 'dev-token' }),
      loginRedirect: () => {},
      logoutRedirect: () => { sessionStorage.removeItem('epmt.devToken'); window.location.reload(); },
      devToken: token,
    };
    return { msal: devMsal, scope: cfg.scope };
  }
  const msal = new PublicClientApplication({
    auth: {
      clientId: cfg.clientId,
      authority: `https://login.microsoftonline.com/${cfg.tenantId}`,
      redirectUri: window.location.origin,
      postLogoutRedirectUri: window.location.origin,
    },
    cache: { cacheLocation: 'sessionStorage' },
  });
  await msal.initialize();
  const result = await msal.handleRedirectPromise();
  if (result?.account) {
    msal.setActiveAccount(result.account);
  } else if (!msal.getActiveAccount() && msal.getAllAccounts().length) {
    msal.setActiveAccount(msal.getAllAccounts()[0]);
  }
  return { msal, scope: cfg.scope };
}

export function makeTokenProvider(msal, scope) {
  return async () => {
    if (msal.devToken) return msal.devToken;
    const account = msal.getActiveAccount();
    if (!account) {
      await msal.loginRedirect({ scopes: [scope] });
      return null;
    }
    try {
      const result = await msal.acquireTokenSilent({ scopes: [scope], account });
      return result.accessToken;
    } catch (err) {
      if (err instanceof InteractionRequiredAuthError) {
        await msal.acquireTokenRedirect({ scopes: [scope], account });
        return null;
      }
      throw err;
    }
  };
}
