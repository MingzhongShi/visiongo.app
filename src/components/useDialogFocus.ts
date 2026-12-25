import { useEffect, useRef, type RefObject } from 'react';

/**
 * Modal focus handling: focus moves into the dialog when it opens, Tab stays inside,
 * Escape closes, and focus returns to the previous element on close. `close` is read
 * through a ref, so a parent passing an inline callback does not re-run the effect
 * (which would steal focus back to the first element on every render).
 */
export function useDialogFocus(open: boolean, ref: RefObject<HTMLElement | null>, close: () => void) {
  const closeRef = useRef(close);
  closeRef.current = close;
  useEffect(() => {
    if (!open || !ref.current) return;
    const previous = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    const container = ref.current;
    const elements = () => Array.from(container.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex="0"]')).filter(element => element.getClientRects().length > 0 && !element.matches(':disabled') && !element.closest('[aria-hidden="true"]'));
    document.body.style.overflow = 'hidden';
    (elements()[0] || container).focus();
    // On document, so Escape and Tab work even when focus has left the dialog (e.g. a click on the backdrop).
    const keyboard = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); closeRef.current(); return; }
      if (event.key !== 'Tab') return;
      const list = elements();
      if (!list.length) { event.preventDefault(); container.focus(); return; }
      const active = document.activeElement;
      const outside = !active || !container.contains(active);
      if (event.shiftKey && (outside || active === list[0] || active === container)) { event.preventDefault(); list[list.length - 1].focus(); }
      else if (!event.shiftKey && (outside || active === list[list.length - 1])) { event.preventDefault(); list[0].focus(); }
    };
    document.addEventListener('keydown', keyboard);
    return () => { document.removeEventListener('keydown', keyboard); document.body.style.overflow = overflow; previous?.focus(); };
  }, [open, ref]);
}
