'use client';

/**
 * Shown when a signed-in page fails, e.g. when the API can't be reached.
 *
 * @param params - The error and a way to try the page again ({ error: Error; reset: () => void }).
 * @returns JSX.Element - The error message and a retry button.
 */
export default function DashboardError({ error, reset }: { error: Error; reset: () => void }) {
  return (
    <section className="card">
      <h1>Something went wrong</h1>
      <p className="notice notice-error" role="alert">
        {error.message || 'The page couldn’t be loaded.'}
      </p>
      <button type="button" className="button" onClick={reset}>
        Try again
      </button>
    </section>
  );
}
