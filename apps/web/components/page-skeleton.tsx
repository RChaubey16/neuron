/** How many placeholder rows a loading card shows. */
const ROWS = [0, 1, 2, 3, 4];

/**
 * A card of placeholder rows, shown while a list's data comes from the API.
 * Screen readers hear "Loading…"; the placeholders are hidden from them.
 *
 * @returns JSX.Element - The card, marked busy.
 */
export function ListSkeleton() {
  return (
    <div className="card" aria-busy="true">
      <p role="status" className="visually-hidden">
        Loading…
      </p>
      {ROWS.map((row) => (
        <span key={row} className="skeleton skeleton-line" aria-hidden="true" />
      ))}
    </div>
  );
}

/**
 * Placeholders for a whole page whose data is still coming from the API: a
 * heading and a card of rows. Used by the `loading.tsx` of the pages that call
 * the API, which Next prefetches with the links, so a click changes the page
 * at once instead of waiting with no feedback.
 *
 * @returns JSX.Element - The placeholders.
 */
export function PageSkeleton() {
  return (
    <section>
      <div className="page-heading" aria-hidden="true">
        <span className="skeleton skeleton-heading" />
      </div>
      <ListSkeleton />
    </section>
  );
}
