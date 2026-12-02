import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import type { ReactNode } from 'react';
import { DocsShell } from '@/components/docs/docs-shell';
import { parseTheme, THEME_COOKIE } from '@/lib/theme';

export const metadata: Metadata = {
  title: { template: '%s · Neuron docs', default: 'Neuron docs' },
  description: 'How to send emails with the Neuron API: API keys, endpoints, templates and limits.',
};

/** The frame around every docs page. Public: it doesn't call the API or need a session. */
export default async function DocsLayout({ children }: { children: ReactNode }) {
  const theme = parseTheme((await cookies()).get(THEME_COOKIE)?.value);
  return <DocsShell theme={theme}>{children}</DocsShell>;
}
