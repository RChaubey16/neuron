/**
 * Shows an email's HTML in a sandboxed frame. The empty `sandbox` attribute
 * blocks scripts, forms and access to the dashboard, so an email's HTML (which
 * may have come from any API client) can't do anything but render.
 *
 * @param params - The HTML and a title for screen readers ({ html: string; title: string }).
 * @returns JSX.Element - The frame.
 */
export function EmailPreview({ html, title }: { html: string; title: string }) {
  return <iframe className="email-preview" sandbox="" srcDoc={html} title={title} />;
}
