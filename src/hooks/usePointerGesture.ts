import { useCallback, useEffect, useRef } from 'react';

// Pointer positions are absolute. Only the latest sample matters for each paint.
export function usePointerGesture() {
  const active = useRef<(() => void) | null>(null);
  useEffect(() => () => active.current?.(), []);

  return useCallback((
    pointerId: number,
    move: (event: PointerEvent) => void,
    finish: () => void
  ) => {
    if (active.current) return;
    let frame = 0;
    let pending: PointerEvent | undefined;

    function flush() {
      frame = 0;
      if (pending) move(pending);
      pending = undefined;
    }

    function queue(event: PointerEvent) {
      if (event.pointerId !== pointerId) return;
      pending = event;
      if (!frame) frame = requestAnimationFrame(flush);
    }

    function cleanup() {
      cancelAnimationFrame(frame);
      window.removeEventListener('pointermove', queue);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      window.removeEventListener('blur', end);
      active.current = null;
    }

    function end(event: Event) {
      if (event instanceof PointerEvent && event.pointerId !== pointerId) return;
      cleanup();
      flush();
      finish();
    }

    active.current = cleanup;
    window.addEventListener('pointermove', queue);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
    window.addEventListener('blur', end);
  }, []);
}
