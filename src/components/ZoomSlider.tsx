import React, { useCallback, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';

interface ZoomSliderProps {
  value: number;
  onChange: (nextK: number) => void;
}

const MIN_ZOOM = 0.1;
const MID_ZOOM = 1.0;
const MAX_ZOOM = 3.0;

function zoomToRatio(k: number): number {
  const clamped = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, k));
  if (clamped <= MID_ZOOM) {
    return ((clamped - MIN_ZOOM) / (MID_ZOOM - MIN_ZOOM)) * 0.5;
  }
  return 0.5 + ((clamped - MID_ZOOM) / (MAX_ZOOM - MID_ZOOM)) * 0.5;
}

function ratioToZoom(ratio: number): number {
  const clamped = Math.min(1, Math.max(0, ratio));
  const raw =
    clamped <= 0.5
      ? MIN_ZOOM + (clamped / 0.5) * (MID_ZOOM - MIN_ZOOM)
      : MID_ZOOM + ((clamped - 0.5) / 0.5) * (MAX_ZOOM - MID_ZOOM);
  return Math.round(raw * 100) / 100;
}

export const ZoomSlider: React.FC<ZoomSliderProps> = ({ value, onChange }) => {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const prefersReducedMotion = useReducedMotion();
  const [isHovered, setIsHovered] = useState(false);
  const [isDragging, setIsDragging] = useState(false);

  const clampedValue = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, value));
  const ratio = zoomToRatio(clampedValue);
  const percent = ratio * 100;
  const formattedValue = clampedValue.toFixed(2);
  const showBubble = isHovered || isDragging;

  const updateFromClientX = useCallback(
    (clientX: number) => {
      const el = trackRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0) return;
      const nextRatio = (clientX - rect.left) / rect.width;
      const nextZoom = ratioToZoom(nextRatio);
      onChange(nextZoom);
    },
    [onChange]
  );

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsDragging(true);
    updateFromClientX(e.clientX);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging) return;
    e.stopPropagation();
    updateFromClientX(e.clientX);
  };

  const handlePointerUpOrCancel = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setIsDragging(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 0.01 : 0.05;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
      e.preventDefault();
      e.stopPropagation();
      const next = Math.max(MIN_ZOOM, Math.round((clampedValue - step) * 100) / 100);
      onChange(next);
    } else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
      e.preventDefault();
      e.stopPropagation();
      const next = Math.min(MAX_ZOOM, Math.round((clampedValue + step) * 100) / 100);
      onChange(next);
    }
  };

  const positionTransition = isDragging || prefersReducedMotion
    ? 'none'
    : 'left 140ms cubic-bezier(0.16, 1, 0.3, 1), width 140ms cubic-bezier(0.16, 1, 0.3, 1)';

  return (
    <div
      role="slider"
      tabIndex={0}
      aria-label="画布缩放倍率"
      aria-valuemin={MIN_ZOOM}
      aria-valuemax={MAX_ZOOM}
      aria-valuenow={Number(formattedValue)}
      aria-valuetext={formattedValue}
      onPointerEnter={() => setIsHovered(true)}
      onPointerLeave={() => setIsHovered(false)}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUpOrCancel}
      onPointerCancel={handlePointerUpOrCancel}
      onKeyDown={handleKeyDown}
      className={`relative h-8 px-2.5 flex items-center rounded-[8px] select-none touch-none outline-none ${
        isDragging ? 'cursor-grabbing' : 'cursor-pointer'
      }`}
    >
      <div ref={trackRef} className="relative w-[68px] h-full flex items-center">
        {/* Track capsule */}
        <div className="relative w-full h-[5px] rounded-full bg-white/[0.16] overflow-hidden pointer-events-none">
          <div
            style={{
              width: `${percent}%`,
              transition: positionTransition,
            }}
            className="absolute inset-y-0 left-0 rounded-full bg-zinc-100"
          />
        </div>

        {/* Circular thumb knob */}
        <span
          style={{
            left: `${percent}%`,
            transition: positionTransition,
          }}
          className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 pointer-events-none flex items-center justify-center"
        >
          <motion.span
            animate={{
              scale: isDragging ? 1.18 : isHovered ? 1.1 : 1,
              boxShadow: isDragging
                ? '0 2px 10px rgba(0, 0, 0, 0.72), 0 0 0 3px rgba(255, 255, 255, 0.14)'
                : isHovered
                ? '0 2px 9px rgba(0, 0, 0, 0.68), 0 0 0 2px rgba(255, 255, 255, 0.08)'
                : '0 2px 6px rgba(0, 0, 0, 0.62), 0 0 0 1px rgba(255, 255, 255, 0.1)',
            }}
            transition={{
              type: prefersReducedMotion ? 'tween' : 'spring',
              stiffness: 520,
              damping: 32,
              duration: prefersReducedMotion ? 0.06 : undefined,
            }}
            className="block w-[15px] h-[15px] rounded-full bg-zinc-100 border border-white/90"
          />
        </span>

        {/* Floating live multiplier bubble following thumb */}
        <div
          style={{
            left: `${percent}%`,
            transition: positionTransition,
          }}
          className="absolute bottom-full mb-2.5 -translate-x-1/2 pointer-events-none z-40"
        >
          <AnimatePresence>
            {showBubble && (
              <motion.div
                key="zoom-value-bubble"
                initial={
                  prefersReducedMotion
                    ? { opacity: 0 }
                    : { opacity: 0, y: 5, scale: 0.88 }
                }
                animate={{
                  opacity: 1,
                  y: isDragging ? -2 : 0,
                  scale: isDragging ? 1.05 : 1,
                }}
                exit={
                  prefersReducedMotion
                    ? { opacity: 0 }
                    : { opacity: 0, y: 4, scale: 0.9 }
                }
                transition={{
                  duration: prefersReducedMotion ? 0.08 : 0.15,
                  ease: [0.16, 1, 0.3, 1],
                }}
                className="min-w-[54px] px-2.5 py-1 rounded-full obsidian-tooltip text-center text-[13px] leading-none font-medium font-mono-tabular text-zinc-100 whitespace-nowrap"
              >
                <motion.span
                  key={formattedValue}
                  initial={
                    prefersReducedMotion
                      ? false
                      : { opacity: 0.72, y: 1.5 }
                  }
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.09, ease: [0.16, 1, 0.3, 1] }}
                  className="inline-block"
                >
                  {formattedValue}
                </motion.span>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
};
