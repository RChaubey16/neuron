import { PageSkeleton } from '@/components/page-skeleton';

/** Shown at once while the page's data comes from the API; Next prefetches it with the links. */
export default function Loading() {
  return <PageSkeleton />;
}
