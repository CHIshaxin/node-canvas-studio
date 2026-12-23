import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

type TooltipSide = 'top' | 'bottom' | 'left' | 'right';

interface ActiveTooltipState {
  text: string;
  preferredSide: TooltipSide;
  triggerRect: DOMRect;
  triggerEl: HTMLElement;
}

interface ComputedPosition {
  left: number;
  top: number;
  resolvedSide: TooltipSide;
  ready: boolean;
}

const SHOW_DELAY_MS = 0;
const TOOLTIP_GAP = 8;
const VIEWPORT_MARGIN = 8;

function parseTooltipSide(raw: string | undefined): TooltipSide {
  if (raw === 'bottom' || raw === 'left' || raw === 'right') return raw;
  return 'top';
}

function getTransformOriginOffset(side: TooltipSide): string {
  switch (side) {
    case 'bottom':
      return 'translate3d(0, -2px, 0)';
    case 'left':
      return 'translate3d(2px, 0, 0)';
    case 'right':
      return 'translate3d(-2px, 0, 0)';
    case 'top':
    default:
      return 'translate3d(0, 2px, 0)';
  }
}

export const GlobalTooltipLayer: React.FC = () => {
  const [active, setActive] = useState<ActiveTooltipState | null>(null);
  const [pos, setPos] = useState<ComputedPosition>({
    left: -9999,
    top: -9999,
    resolvedSide: 'top',
    ready: false,
  });

  const tooltipRef = useRef<HTMLDivElement | null>(null);
  const timerRef = useRef<number | null>(null);
  const trackedTriggerRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const clearTimer = () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };

    const hideImmediate = () => {
      clearTimer();
      trackedTriggerRef.current = null;
      setActive((prev) => (prev ? null : prev));
    };

    const scheduleForElement = (el: HTMLElement, delayMs: number) => {
      const text = el.dataset.tooltip?.trim();
      if (!text) {
        hideImmediate();
        return;
      }

      if (trackedTriggerRef.current === el) {
        return;
      }

      clearTimer();
      trackedTriggerRef.current = el;
      setActive((prev) => (prev ? null : prev));

      const commitShow = () => {
        timerRef.current = null;
        if (!el.isConnected || trackedTriggerRef.current !== el) return;
        const latestText = el.dataset.tooltip?.trim();
        if (!latestText) return;
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 && rect.height === 0) return;

        setActive({
          text: latestText,
          preferredSide: parseTooltipSide(el.dataset.tooltipSide),
          triggerRect: rect,
          triggerEl: el,
        });
      };

      if (delayMs <= 0) {
        commitShow();
      } else {
        timerRef.current = window.setTimeout(commitShow, delayMs);
      }
    };

    const handlePointerOver = (e: PointerEvent) => {
      // Skip tooltip during active drag/button press
      if (e.buttons !== 0) {
        hideImmediate();
        return;
      }
      const target = e.target as HTMLElement | null;
      const trigger = target?.closest<HTMLElement>('[data-tooltip]') ?? null;
      if (!trigger) {
        hideImmediate();
        return;
      }
      scheduleForElement(trigger, SHOW_DELAY_MS);
    };

    const handlePointerOut = (e: PointerEvent) => {
      const current = trackedTriggerRef.current;
      if (!current) return;
      const related = e.relatedTarget as HTMLElement | null;
      if (!related) {
        hideImmediate();
        return;
      }
      if (current.contains(related)) return;
      const nextTrigger = related.closest<HTMLElement>('[data-tooltip]');
      if (!nextTrigger || nextTrigger !== current) {
        hideImmediate();
      }
    };

    const handleFocusIn = (e: FocusEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target || typeof target.matches !== 'function') return;
      // Only show tooltip on keyboard focus, not mouse click focus
      let isFocusVisible = false;
      try {
        isFocusVisible = target.matches(':focus-visible');
      } catch {
        isFocusVisible = false;
      }
      if (!isFocusVisible) return;
      const trigger = target.closest<HTMLElement>('[data-tooltip]');
      if (trigger) {
        scheduleForElement(trigger, 0);
      }
    };

    const handleFocusOut = () => {
      hideImmediate();
    };

    document.addEventListener('pointerover', handlePointerOver, true);
    document.addEventListener('pointerout', handlePointerOut, true);
    document.addEventListener('focusin', handleFocusIn, true);
    document.addEventListener('focusout', handleFocusOut, true);
    document.addEventListener('pointerdown', hideImmediate, true);
    document.addEventListener('wheel', hideImmediate, true);
    document.addEventListener('keydown', hideImmediate, true);
    document.addEventListener('scroll', hideImmediate, true);
    window.addEventListener('resize', hideImmediate);
    window.addEventListener('blur', hideImmediate);

    return () => {
      clearTimer();
      document.removeEventListener('pointerover', handlePointerOver, true);
      document.removeEventListener('pointerout', handlePointerOut, true);
      document.removeEventListener('focusin', handleFocusIn, true);
      document.removeEventListener('focusout', handleFocusOut, true);
      document.removeEventListener('pointerdown', hideImmediate, true);
      document.removeEventListener('wheel', hideImmediate, true);
      document.removeEventListener('keydown', hideImmediate, true);
      document.removeEventListener('scroll', hideImmediate, true);
      window.removeEventListener('resize', hideImmediate);
      window.removeEventListener('blur', hideImmediate);
    };
  }, []);

  useLayoutEffect(() => {
    if (!active || !tooltipRef.current) {
      setPos((prev) => (prev.ready ? { ...prev, ready: false } : prev));
      return;
    }

    const tipRect = tooltipRef.current.getBoundingClientRect();
    const tipW = tipRect.width;
    const tipH = tipRect.height;
    const vwW = window.innerWidth;
    const vwH = window.innerHeight;
    const rect = active.triggerEl.isConnected
      ? active.triggerEl.getBoundingClientRect()
      : active.triggerRect;

    let side: TooltipSide = active.preferredSide;

    // Flip side if overflowing viewport edge
    if (
      side === 'top' &&
      rect.top - TOOLTIP_GAP - tipH < VIEWPORT_MARGIN &&
      rect.bottom + TOOLTIP_GAP + tipH <= vwH - VIEWPORT_MARGIN
    ) {
      side = 'bottom';
    } else if (
      side === 'bottom' &&
      rect.bottom + TOOLTIP_GAP + tipH > vwH - VIEWPORT_MARGIN &&
      rect.top - TOOLTIP_GAP - tipH >= VIEWPORT_MARGIN
    ) {
      side = 'top';
    } else if (
      side === 'right' &&
      rect.right + TOOLTIP_GAP + tipW > vwW - VIEWPORT_MARGIN &&
      rect.left - TOOLTIP_GAP - tipW >= VIEWPORT_MARGIN
    ) {
      side = 'left';
    } else if (
      side === 'left' &&
      rect.left - TOOLTIP_GAP - tipW < VIEWPORT_MARGIN &&
      rect.right + TOOLTIP_GAP + tipW <= vwW - VIEWPORT_MARGIN
    ) {
      side = 'right';
    }

    let left = 0;
    let top = 0;

    if (side === 'top') {
      left = rect.left + rect.width / 2 - tipW / 2;
      top = rect.top - TOOLTIP_GAP - tipH;
    } else if (side === 'bottom') {
      left = rect.left + rect.width / 2 - tipW / 2;
      top = rect.bottom + TOOLTIP_GAP;
    } else if (side === 'right') {
      left = rect.right + TOOLTIP_GAP;
      top = rect.top + rect.height / 2 - tipH / 2;
    } else {
      left = rect.left - TOOLTIP_GAP - tipW;
      top = rect.top + rect.height / 2 - tipH / 2;
    }

    // Clamp cleanly within viewport margins
    left = Math.max(VIEWPORT_MARGIN, Math.min(vwW - tipW - VIEWPORT_MARGIN, left));
    top = Math.max(VIEWPORT_MARGIN, Math.min(vwH - tipH - VIEWPORT_MARGIN, top));

    setPos({
      left: Math.round(left),
      top: Math.round(top),
      resolvedSide: side,
      ready: true,
    });
  }, [active]);

  if (!active || typeof document === 'undefined') return null;

  return createPortal(
    <div
      ref={tooltipRef}
      role="tooltip"
      style={{
        left: pos.left,
        top: pos.top,
        opacity: pos.ready ? 1 : 0,
        transform: pos.ready
          ? 'translate3d(0, 0, 0)'
          : getTransformOriginOffset(pos.resolvedSide),
        transition: 'opacity 75ms cubic-bezier(0.16, 1, 0.3, 1), transform 75ms cubic-bezier(0.16, 1, 0.3, 1)',
      }}
      className="fixed z-[9999] pointer-events-none select-none px-2.5 py-1.5 rounded-[7px] obsidian-tooltip text-[13px] leading-[1.35] font-medium tracking-[0.005em] text-zinc-100 whitespace-nowrap max-w-[260px] truncate"
    >
      {active.text}
    </div>,
    document.body
  );
};
