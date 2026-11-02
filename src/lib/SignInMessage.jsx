import React from 'react';

export default function SignInMessage({ title, message, onSignOut }) {
  return (
    <div className="min-h-screen flex items-center justify-center bg-background p-4">
      <div className="w-full max-w-sm rounded-lg border bg-card p-6 space-y-3">
        <h1 className="text-lg font-semibold">{title}</h1>
        <p className="text-sm text-muted-foreground">{message}</p>
        {onSignOut && (
          <button className="text-sm underline hover:text-foreground" onClick={onSignOut}>
            Sign in as someone else
          </button>
        )}
      </div>
    </div>
  );
}
