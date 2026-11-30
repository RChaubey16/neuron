import type { SessionUser } from '@neuron/core';
import { cookies } from 'next/headers';
import type { ReactNode } from 'react';
import { DashboardShell } from '@/components/dashboard-shell';
import { api } from '@/lib/api';
import { parseTheme, THEME_COOKIE } from '@/lib/theme';

/**
 * The frame around every signed-in page: the sidebar with the navigation,
 * theme switch and account. Loading the user also checks the session: without
 * one, the API client sends the browser to sign-in.
 */
export default async function DashboardLayout({ children }: { children: ReactNode }) {
  const user = await api<SessionUser>('/auth/me');
  const theme = parseTheme((await cookies()).get(THEME_COOKIE)?.value);

  return (
    <DashboardShell email={user.email} name={user.name} theme={theme}>
      {children}
    </DashboardShell>
  );
}
