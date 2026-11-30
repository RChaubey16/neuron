import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import type { ReactNode } from 'react';
import { parseTheme, THEME_COOKIE, themeAttribute } from '@/lib/theme';
import './globals.css';

export const metadata: Metadata = {
  title: 'Neuron',
  description: 'Neuron dashboard: API keys, email templates and the message log.',
};

/**
 * The document around every page. The chosen theme is set on <html> here, on
 * the server, so the first paint already has the right colours; without a
 * choice, the stylesheet follows the operating system.
 */
export default async function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  const theme = parseTheme((await cookies()).get(THEME_COOKIE)?.value);

  return (
    <html lang="en" data-theme={themeAttribute(theme)}>
      <body>{children}</body>
    </html>
  );
}
