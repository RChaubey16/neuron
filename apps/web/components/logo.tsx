/**
 * Neuron's mark: an N drawn as one path, from the node where a signal starts
 * to the red dot where a notification arrives. The path takes the text colour,
 * so it follows light and dark mode; the dot stays red. Decorative: the
 * product name is always written next to it.
 *
 * @param params - Its size in pixels ({ size?: number }, defaults to 24).
 * @returns JSX.Element - The mark.
 */
export function Logo({ size = 24 }: { size?: number }) {
  return (
    <svg
      className="logo"
      width={size}
      height={size}
      viewBox="0 0 32 32"
      aria-hidden="true"
      focusable="false"
    >
      <path
        d="M9.5 22.5V9.5L22.5 22.5V9.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="3.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="9.5" cy="22.5" r="2.6" fill="currentColor" />
      <circle cx="22.5" cy="9.5" r="3.6" fill="var(--signal)" />
    </svg>
  );
}
