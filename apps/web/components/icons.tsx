import type { ReactNode } from 'react';

/**
 * Draws a 24×24 outline icon in the current text colour. Icons are decorative:
 * every one sits next to a text label or inside a button with an accessible name.
 *
 * @param params - The icon's paths and its size ({ children: ReactNode; size?: number }).
 * @returns JSX.Element - The icon.
 */
function Icon({ children, size = 18 }: { children: ReactNode; size?: number }) {
  return (
    <svg
      className="icon"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

/**
 * An inbox tray, for the message log.
 *
 * @returns JSX.Element - The icon.
 */
export function InboxIcon() {
  return (
    <Icon>
      <path d="M3 13h5l1.5 3h5L16 13h5" />
      <path d="M5.5 5h13L21 13v5a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18v-5z" />
    </Icon>
  );
}

/**
 * A key, for API keys.
 *
 * @returns JSX.Element - The icon.
 */
export function KeyIcon() {
  return (
    <Icon>
      <circle cx="8" cy="15" r="4" />
      <path d="M10.8 12.2 20 3M16 7l2.5 2.5M18.5 4.5 21 7" />
    </Icon>
  );
}

/**
 * A page layout, for templates.
 *
 * @returns JSX.Element - The icon.
 */
export function TemplateIcon() {
  return (
    <Icon>
      <rect x="3.5" y="3.5" width="17" height="17" rx="2" />
      <path d="M3.5 9h17M9 9v11.5" />
    </Icon>
  );
}

/**
 * A sun, for the light theme.
 *
 * @returns JSX.Element - The icon.
 */
export function SunIcon() {
  return (
    <Icon size={16}>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2.5v2M12 19.5v2M4.6 4.6l1.4 1.4M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4 6 18M18 6l1.4-1.4" />
    </Icon>
  );
}

/**
 * A moon, for the dark theme.
 *
 * @returns JSX.Element - The icon.
 */
export function MoonIcon() {
  return (
    <Icon size={16}>
      <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" />
    </Icon>
  );
}

/**
 * A screen, for following the system's theme.
 *
 * @returns JSX.Element - The icon.
 */
export function MonitorIcon() {
  return (
    <Icon size={16}>
      <rect x="3" y="4" width="18" height="12.5" rx="1.5" />
      <path d="M8.5 20.5h7M12 16.5v4" />
    </Icon>
  );
}

/**
 * Three lines, for opening the menu on small screens.
 *
 * @returns JSX.Element - The icon.
 */
export function MenuIcon() {
  return (
    <Icon size={20}>
      <path d="M4 7h16M4 12h16M4 17h16" />
    </Icon>
  );
}

/**
 * A cross, for closing the menu.
 *
 * @returns JSX.Element - The icon.
 */
export function CloseIcon() {
  return (
    <Icon size={20}>
      <path d="M6 6l12 12M18 6 6 18" />
    </Icon>
  );
}

/**
 * A door with an arrow leaving it, for signing out.
 *
 * @returns JSX.Element - The icon.
 */
export function SignOutIcon() {
  return (
    <Icon size={16}>
      <path d="M14 4.5h4A1.5 1.5 0 0 1 19.5 6v12a1.5 1.5 0 0 1-1.5 1.5h-4M10 16.5 5.5 12 10 7.5M5.5 12H15" />
    </Icon>
  );
}

/**
 * An open book, for the API docs.
 *
 * @returns JSX.Element - The icon.
 */
export function BookIcon() {
  return (
    <Icon>
      <path d="M12 6.5C10.5 5.3 8.3 4.5 4 4.5v13c4.3 0 6.5.8 8 2 1.5-1.2 3.7-2 8-2v-13c-4.3 0-6.5.8-8 2z" />
      <path d="M12 6.5v13" />
    </Icon>
  );
}

/**
 * Two overlapping sheets, for copying.
 *
 * @returns JSX.Element - The icon.
 */
export function CopyIcon() {
  return (
    <Icon size={15}>
      <rect x="8.5" y="8.5" width="11" height="11" rx="1.8" />
      <path d="M15.5 8.5V6a1.5 1.5 0 0 0-1.5-1.5H6A1.5 1.5 0 0 0 4.5 6v8A1.5 1.5 0 0 0 6 15.5h2.5" />
    </Icon>
  );
}

/**
 * A tick, for something done.
 *
 * @returns JSX.Element - The icon.
 */
export function CheckIcon() {
  return (
    <Icon size={15}>
      <path d="m5 12.5 4.5 4.5L19 7.5" />
    </Icon>
  );
}
