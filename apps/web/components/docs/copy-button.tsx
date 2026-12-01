'use client';

import { useRef, useState } from 'react';
import { CheckIcon, CopyIcon } from '../icons';

/** How long the button says "Copied" after a copy. */
const COPIED_MS = 2_000;

/**
 * A button that copies text to the clipboard, and says so for two seconds.
 * The confirmation is announced to screen readers through the button's name.
 *
 * @param params - The text to copy ({ text: string }).
 * @returns JSX.Element - The button.
 */
export function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  /**
   * Copies the text and shows the confirmation. If the browser refuses (no
   * clipboard permission, or an insecure page), nothing changes.
   *
   * @returns Promise<void> - Resolves once the text is copied or refused.
   */
  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      return;
    }
    setCopied(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), COPIED_MS);
  };

  return (
    <button
      type="button"
      className="copy-button"
      onClick={copy}
      aria-label={copied ? 'Copied' : 'Copy code'}
      title="Copy"
    >
      {copied ? <CheckIcon /> : <CopyIcon />}
      <span aria-hidden="true">{copied ? 'Copied' : 'Copy'}</span>
    </button>
  );
}
