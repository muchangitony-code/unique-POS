import React from 'react';
import { Redirect, useLocation } from 'wouter';
import { useAuth } from '@/contexts/AuthContext';
import { getTier, type FunctionalTier } from '@/lib/permissions';
import { Sidebar } from './layout/Sidebar';
import { TopNav } from './layout/TopNav';
import AccessDenied from '@/pages/access-denied';

interface ProtectedRouteProps {
  children: React.ReactNode;
  title?: string;
  /** If provided, only users whose tier is in this list may view the page. */
  allowedTiers?: FunctionalTier[];
}

export function ProtectedRoute({ children, title, allowedTiers }: ProtectedRouteProps) {
  const { token, user, authReady } = useAuth();
  const [location] = useLocation();

  // Do not render protected pages until any browser-stored token has been
  // checked against the server. This avoids trapping a device on a dashboard
  // whose stale token makes every API request fail with HTTP 401.
  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background text-foreground">
        <p className="text-sm text-muted-foreground">Checking your session…</p>
      </div>
    );
  }

  if (!token) {
    return <Redirect to={`/login?redirect=${encodeURIComponent(location)}`} />;
  }

  const tier = getTier(user?.role);
  const denied = allowedTiers && (!tier || !allowedTiers.includes(tier));

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col md:flex-row overflow-hidden">
      <Sidebar />
      <div className="flex-1 flex flex-col w-full overflow-hidden">
        <TopNav title={denied ? 'Access Denied' : title} />
        <main className="flex-1 overflow-auto bg-muted/20">
          {denied ? <AccessDenied /> : children}
        </main>
      </div>
    </div>
  );
}
