'use client';

import { useId, useSyncExternalStore, type KeyboardEvent } from 'react';
import type { CodeSample } from '@/lib/docs';
import { CopyButton } from './copy-button';

/** Where the reader's chosen language is remembered, in this browser only. */
const LANGUAGE_KEY = 'neuron_docs_language';
/** Fired on this page when the language changes, so every code block follows. */
const LANGUAGE_EVENT = 'neuron-docs-language';

/**
 * Reads the remembered language. Storage can be blocked (private windows,
 * blocked site data), in which case there's no choice yet.
 *
 * @returns string | null - The language's label, or null.
 */
function readLanguage(): string | null {
  try {
    return localStorage.getItem(LANGUAGE_KEY);
  } catch {
    return null;
  }
}

/**
 * Remembers the chosen language and tells every code block on the page.
 *
 * @param label - The language's label, e.g. `Python` (string).
 * @returns void - The choice is stored (when storage works) and announced.
 */
function chooseLanguage(label: string): void {
  try {
    localStorage.setItem(LANGUAGE_KEY, label);
  } catch {
    // Not remembered; this page still switches.
  }
  window.dispatchEvent(new CustomEvent(LANGUAGE_EVENT, { detail: label }));
}

/** The last language chosen on this page, for when storage is blocked. */
let pageLanguage: string | null = null;

/**
 * Subscribes to language changes, from this page or another tab.
 *
 * @param onChange - Called when the language changes (() => void).
 * @returns () => void - Unsubscribes.
 */
function subscribe(onChange: () => void): () => void {
  const onPageChange = (event: Event) => {
    pageLanguage = (event as CustomEvent<string>).detail;
    onChange();
  };
  // A choice made in another tab replaces this page's.
  const onStorage = () => {
    pageLanguage = null;
    onChange();
  };
  window.addEventListener(LANGUAGE_EVENT, onPageChange);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(LANGUAGE_EVENT, onPageChange);
    window.removeEventListener('storage', onStorage);
  };
}

/**
 * An API call in several languages, one tab each, with a copy button. The
 * chosen language is shared by every code block and remembered for the next
 * visit. The server renders the first tab, so the page works without
 * JavaScript.
 *
 * @param params - The samples, and an optional title shown before the tabs
 *   ({ samples: CodeSample[]; title?: string }).
 * @returns JSX.Element - The tabbed code block.
 */
export function CodeTabs({ samples, title }: { samples: CodeSample[]; title?: string }) {
  const id = useId();
  const chosen = useSyncExternalStore(
    subscribe,
    () => pageLanguage ?? readLanguage(),
    () => null,
  );
  const active = samples.find((sample) => sample.label === chosen) ?? samples[0]!;

  /**
   * Moves between tabs with the arrow keys, as in a native tab list.
   *
   * @param event - The key press (KeyboardEvent).
   * @returns void - The next or previous tab is chosen and focused.
   */
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const index = samples.indexOf(active);
    const next = samples[(index + step + samples.length) % samples.length]!;
    chooseLanguage(next.label);
    event.currentTarget.querySelector<HTMLButtonElement>(`[data-label="${next.label}"]`)?.focus();
  };

  return (
    <div className="code-panel">
      <div className="code-panel-header">
        {title ? <span className="code-panel-title">{title}</span> : null}
        <div className="code-tabs" role="tablist" aria-label="Language" onKeyDown={onKeyDown}>
          {samples.map((sample) => {
            const selected = sample === active;
            return (
              <button
                key={sample.label}
                type="button"
                role="tab"
                id={`${id}-${sample.label}`}
                aria-selected={selected}
                aria-controls={`${id}-panel`}
                tabIndex={selected ? 0 : -1}
                data-label={sample.label}
                className="code-tab"
                onClick={() => chooseLanguage(sample.label)}
              >
                {sample.label}
              </button>
            );
          })}
        </div>
        <CopyButton text={active.code} />
      </div>
      <pre
        id={`${id}-panel`}
        role="tabpanel"
        aria-labelledby={`${id}-${active.label}`}
        tabIndex={0}
      >
        <code>{active.code}</code>
      </pre>
    </div>
  );
}
