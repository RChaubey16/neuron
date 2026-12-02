'use client';

import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';

/**
 * Keeps the small-screen sidebar drawer's state. The drawer is open only
 * while the page it was opened on is still showing, so choosing a page closes
 * it without an extra render; Escape closes it too.
 *
 * @returns { open: boolean; setOpen: (next: boolean) => void } - Whether it's
 *   open, and a function that opens or closes it.
 */
export function useDrawer(): { open: boolean; setOpen: (next: boolean) => void } {
  const pathname = usePathname();
  const [openedOn, setOpenedOn] = useState<string | null>(null);
  const open = openedOn === pathname;

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpenedOn(null);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  return { open, setOpen: (next) => setOpenedOn(next ? pathname : null) };
}
