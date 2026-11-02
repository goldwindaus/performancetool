import React from 'react'
import ReactDOM from 'react-dom/client'
import App from '@/App.jsx'
import { setTokenProvider } from '@/api/apiClient'
import { createMsal, makeTokenProvider } from '@/lib/msal'
import SignInMessage from '@/lib/SignInMessage'
import '@/index.css'

const root = ReactDOM.createRoot(document.getElementById('root'))

createMsal()
  .then(({ msal, scope }) => {
    setTokenProvider(makeTokenProvider(msal, scope))
    root.render(<App msal={msal} scope={scope} />)
  })
  .catch(err => {
    root.render(<SignInMessage title="Sign-in unavailable" message={err.message} />)
  })
