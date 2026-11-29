import type { TemplateVariables } from '@neuron/core';
import { Text } from '@react-email/components';
import { formatMinutes, Layout, styles } from './layout.js';

/**
 * Builds the verification code template's subject. The code itself is left
 * out of the subject, so it doesn't show on lock screens and in notifications.
 *
 * @param params - The template's checked variables (TemplateVariables<'verification-code'>).
 * @returns string - The subject line.
 */
export function verificationCodeSubject({
  productName,
}: TemplateVariables<'verification-code'>): string {
  return `Your ${productName} verification code`;
}

/**
 * The one-time code email, for sign-in or confirming an email address.
 *
 * @param params - The template's checked variables (TemplateVariables<'verification-code'>).
 * @returns JSX.Element - The email.
 */
export function VerificationCodeEmail({
  productName,
  code,
  expiresInMinutes,
}: TemplateVariables<'verification-code'>) {
  return (
    <Layout
      productName={productName}
      preview={`Enter this code to continue in ${productName}.`}
      heading="Your verification code"
    >
      <Text style={styles.text}>Enter this code in {productName} to continue:</Text>
      <Text style={styles.code}>{code}</Text>
      {expiresInMinutes ? (
        <Text style={styles.text}>The code works for {formatMinutes(expiresInMinutes)}.</Text>
      ) : null}
      <Text style={styles.text}>
        If you didn’t ask for a code, you can ignore this email. Don’t share the code with anyone.
      </Text>
    </Layout>
  );
}
