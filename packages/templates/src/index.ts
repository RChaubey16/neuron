import type { TemplateId, TemplateVariables } from '@neuron/core';
import { render, toPlainText } from '@react-email/components';
import { createElement, type ReactElement } from 'react';
import { NotificationEmail, notificationSubject } from './emails/notification.js';
import { PasswordResetEmail, passwordResetSubject } from './emails/password-reset.js';
import { VerificationCodeEmail, verificationCodeSubject } from './emails/verification-code.js';
import { WelcomeEmail, welcomeSubject } from './emails/welcome.js';

export { formatMinutes } from './emails/layout.js';
export { toParagraphs } from './emails/notification.js';

/** An email built from a template, ready to store and send. */
export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

interface TemplateEntry<T extends TemplateId> {
  /** A short name for the dashboard. */
  name: string;
  subject: (variables: TemplateVariables<T>) => string;
  component: (variables: TemplateVariables<T>) => ReactElement;
  /** Variables that show the template off, for previews and tests. */
  example: TemplateVariables<T>;
}

/** Every template, with its component, subject and example variables. */
export const TEMPLATES: { [T in TemplateId]: TemplateEntry<T> } = {
  welcome: {
    name: 'Welcome',
    subject: welcomeSubject,
    component: WelcomeEmail,
    example: { productName: 'Acme', name: 'Ada', actionUrl: 'https://acme.example.com/start' },
  },
  'password-reset': {
    name: 'Password reset',
    subject: passwordResetSubject,
    component: PasswordResetEmail,
    example: {
      productName: 'Acme',
      name: 'Ada',
      resetUrl: 'https://acme.example.com/reset?token=example',
      expiresInMinutes: 60,
    },
  },
  'verification-code': {
    name: 'Verification code',
    subject: verificationCodeSubject,
    component: VerificationCodeEmail,
    example: { productName: 'Acme', code: '482913', expiresInMinutes: 10 },
  },
  notification: {
    name: 'Notification',
    subject: notificationSubject,
    component: NotificationEmail,
    example: {
      productName: 'Acme',
      heading: 'Your export is ready',
      body: 'The export you asked for has finished.\n\nIt stays available for 7 days.',
      actionUrl: 'https://acme.example.com/exports/42',
      actionLabel: 'Download',
    },
  },
};

/**
 * Builds an email from a template: its subject, HTML and plain-text version.
 * React escapes every variable, so text can't add HTML to the email. The
 * variables must already be checked with checkTemplateVariables from
 * @neuron/core.
 *
 * @param templateId - Which template to use (T).
 * @param variables - The template's checked variables (TemplateVariables<T>).
 * @param subject - A subject to use instead of the template's (string, optional).
 * @returns Promise<RenderedEmail> - The subject, HTML and plain text.
 */
export async function renderTemplate<T extends TemplateId>(
  templateId: T,
  variables: TemplateVariables<T>,
  subject?: string,
): Promise<RenderedEmail> {
  const entry = TEMPLATES[templateId];
  const html = await render(
    createElement(entry.component as (props: TemplateVariables<T>) => ReactElement, variables),
  );
  return {
    subject: subject ?? entry.subject(variables),
    html,
    text: toPlainText(html),
  };
}
