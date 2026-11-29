import type { TemplateVariables } from '@neuron/core';
import { Text } from '@react-email/components';
import { Action, Layout, styles } from './layout.js';

/**
 * Builds the welcome template's subject.
 *
 * @param params - The template's checked variables (TemplateVariables<'welcome'>).
 * @returns string - The subject line.
 */
export function welcomeSubject({ productName }: TemplateVariables<'welcome'>): string {
  return `Welcome to ${productName}`;
}

/**
 * The welcome email, sent when someone signs up.
 *
 * @param params - The template's checked variables (TemplateVariables<'welcome'>).
 * @returns JSX.Element - The email.
 */
export function WelcomeEmail({ productName, name, actionUrl }: TemplateVariables<'welcome'>) {
  return (
    <Layout
      productName={productName}
      preview={`Your ${productName} account is ready.`}
      heading={`Welcome to ${productName}, ${name}!`}
    >
      <Text style={styles.text}>
        Thanks for signing up. Your account is ready, and you can start whenever you like.
      </Text>
      {actionUrl ? <Action href={actionUrl} label="Get started" /> : null}
      <Text style={styles.text}>If you have any questions, just reply to this email.</Text>
    </Layout>
  );
}
