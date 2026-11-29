import type { TemplateVariables } from '@neuron/core';
import { Text } from '@react-email/components';
import { Action, Layout, styles } from './layout.js';

/**
 * Builds the notification template's subject: its heading.
 *
 * @param params - The template's checked variables (TemplateVariables<'notification'>).
 * @returns string - The subject line.
 */
export function notificationSubject({ heading }: TemplateVariables<'notification'>): string {
  return heading;
}

/**
 * Splits plain text into paragraphs at blank lines. Single line breaks stay
 * inside a paragraph.
 *
 * @param body - The text (string).
 * @returns string[] - The paragraphs, trimmed, without empty ones.
 */
export function toParagraphs(body: string): string[] {
  return body
    .split(/\r?\n\s*\r?\n/)
    .map((paragraph) => paragraph.trim())
    .filter((paragraph) => paragraph.length > 0);
}

/**
 * A general-purpose email: a heading, a plain-text message and an optional button.
 *
 * @param params - The template's checked variables (TemplateVariables<'notification'>).
 * @returns JSX.Element - The email.
 */
export function NotificationEmail({
  productName,
  heading,
  body,
  actionUrl,
  actionLabel,
}: TemplateVariables<'notification'>) {
  const paragraphs = toParagraphs(body);
  return (
    <Layout productName={productName} preview={paragraphs[0] ?? heading} heading={heading}>
      {paragraphs.map((paragraph, index) => (
        <Text key={index} style={{ ...styles.text, whiteSpace: 'pre-line' }}>
          {paragraph}
        </Text>
      ))}
      {actionUrl ? <Action href={actionUrl} label={actionLabel ?? 'Open'} /> : null}
    </Layout>
  );
}
