import type { TemplateVariables } from '@neuron/core';
import { Text } from '@react-email/components';
import { Action, formatMinutes, Layout, styles } from './layout.js';

/**
 * Builds the password reset template's subject.
 *
 * @param params - The template's checked variables (TemplateVariables<'password-reset'>).
 * @returns string - The subject line.
 */
export function passwordResetSubject({ productName }: TemplateVariables<'password-reset'>): string {
  return `Reset your ${productName} password`;
}

/**
 * The password reset email, with the reset link and how long it works.
 *
 * @param params - The template's checked variables (TemplateVariables<'password-reset'>).
 * @returns JSX.Element - The email.
 */
export function PasswordResetEmail({
  productName,
  name,
  resetUrl,
  expiresInMinutes,
}: TemplateVariables<'password-reset'>) {
  return (
    <Layout
      productName={productName}
      preview={`Use this link to choose a new ${productName} password.`}
      heading="Reset your password"
    >
      <Text style={styles.text}>{name ? `Hi ${name},` : 'Hi,'}</Text>
      <Text style={styles.text}>
        Someone asked to reset the password for your {productName} account. Use the button below to
        choose a new one.
      </Text>
      <Action href={resetUrl} label="Reset password" />
      {expiresInMinutes ? (
        <Text style={styles.text}>This link works for {formatMinutes(expiresInMinutes)}.</Text>
      ) : null}
      <Text style={styles.text}>
        If you didn’t ask for this, you can ignore this email. Your password won’t change.
      </Text>
    </Layout>
  );
}
