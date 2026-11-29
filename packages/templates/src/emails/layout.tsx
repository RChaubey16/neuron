import {
  Body,
  Button,
  Container,
  Head,
  Heading,
  Hr,
  Html,
  Preview,
  Section,
  Text,
} from '@react-email/components';
import type { ReactNode } from 'react';

/**
 * Inline styles: many email clients ignore <style> blocks, so every element
 * carries its own. Plain colours and system fonts render the same everywhere.
 */
export const styles = {
  body: {
    backgroundColor: '#f4f4f5',
    fontFamily:
      '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
    margin: 0,
    padding: '24px 0',
  },
  container: {
    backgroundColor: '#ffffff',
    border: '1px solid #e4e4e7',
    borderRadius: '8px',
    margin: '0 auto',
    maxWidth: '560px',
    padding: '32px',
  },
  heading: {
    color: '#18181b',
    fontSize: '22px',
    fontWeight: 600,
    lineHeight: '30px',
    margin: '0 0 16px',
  },
  text: { color: '#3f3f46', fontSize: '15px', lineHeight: '24px', margin: '0 0 16px' },
  muted: { color: '#71717a', fontSize: '13px', lineHeight: '20px', margin: '0 0 8px' },
  button: {
    backgroundColor: '#18181b',
    borderRadius: '6px',
    color: '#ffffff',
    display: 'inline-block',
    fontSize: '15px',
    fontWeight: 600,
    padding: '12px 20px',
    textDecoration: 'none',
  },
  code: {
    backgroundColor: '#f4f4f5',
    borderRadius: '6px',
    color: '#18181b',
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
    fontSize: '28px',
    fontWeight: 600,
    letterSpacing: '6px',
    margin: '0 0 16px',
    padding: '16px',
    textAlign: 'center' as const,
  },
  link: { color: '#3f3f46', fontSize: '13px', lineHeight: '20px', wordBreak: 'break-all' as const },
  hr: { borderColor: '#e4e4e7', margin: '24px 0 16px' },
} as const;

export interface LayoutProps {
  productName: string;
  /** The line inbox lists show after the subject. */
  preview: string;
  heading: string;
  children: ReactNode;
}

/**
 * Wraps an email's content in the shared frame: preview text, a card with the
 * heading, and a footer naming the product.
 *
 * @param params - The product name, preview text, heading and content (LayoutProps).
 * @returns JSX.Element - The whole email document.
 */
export function Layout({ productName, preview, heading, children }: LayoutProps) {
  return (
    <Html lang="en">
      <Head />
      <Preview>{preview}</Preview>
      <Body style={styles.body}>
        <Container style={styles.container}>
          <Heading as="h1" style={styles.heading}>
            {heading}
          </Heading>
          {children}
          <Hr style={styles.hr} />
          <Text style={styles.muted}>{`Sent by ${productName}.`}</Text>
        </Container>
      </Body>
    </Html>
  );
}

export interface ActionProps {
  href: string;
  label: string;
}

/**
 * A button, with the URL written out under it for clients that block buttons
 * or images, and for people who'd rather copy the link.
 *
 * @param params - Where the button goes and its text (ActionProps).
 * @returns JSX.Element - The button and the written-out link.
 */
export function Action({ href, label }: ActionProps) {
  return (
    <Section style={{ margin: '8px 0 16px' }}>
      <Button href={href} style={styles.button}>
        {label}
      </Button>
      <Text style={{ ...styles.muted, marginTop: '16px' }}>
        Or open this link: <span style={styles.link}>{href}</span>
      </Text>
    </Section>
  );
}

/**
 * Writes a number of minutes the way people say it: `15 minutes`, `1 hour`,
 * `2 days`. Whole hours and days are shown as such; anything else in minutes.
 *
 * @param minutes - The number of minutes, at least 1 (number).
 * @returns string - The duration in words.
 */
export function formatMinutes(minutes: number): string {
  const unit = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;
  if (minutes % (24 * 60) === 0) return unit(minutes / (24 * 60), 'day');
  if (minutes % 60 === 0) return unit(minutes / 60, 'hour');
  return unit(minutes, 'minute');
}
