import React from 'react';
import { motion } from 'motion/react';

export const EmptyCanvasPrompt: React.FC = () => {
  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.97 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.97 }}
      transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
      aria-hidden="true"
      className="fixed inset-0 z-[12] pointer-events-none select-none flex items-center justify-center"
    >
      {/* Optically centered studio lockup (subtle upward lift to balance top chrome) */}
      <div className="relative -translate-y-4 flex flex-col items-center">
        {/* Single subtle radial scrim to calm dot-grid noise behind the guide */}
        <div
          className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[420px] h-[420px] rounded-full pointer-events-none"
          style={{
            background:
              'radial-gradient(circle closest-side at 50% 50%, rgba(8, 8, 10, 0.88) 0%, rgba(8, 8, 10, 0.68) 38%, rgba(8, 8, 10, 0.28) 70%, rgba(8, 8, 10, 0) 100%)',
          }}
        />

        {/* Optically Balanced Double-Click Cursor Stage (72x52px; hotspot at 32,21 aligns combined visual centroid to exact 36px center) */}
        <div className="relative w-[72px] h-[52px]">
          {/* Whisper-quiet resting surface reticle anchored directly under the pointer apex */}
          <span
            style={{ left: 32, top: 21 }}
            className="absolute -translate-x-1/2 -translate-y-1/2 w-[18px] h-[18px] rounded-full border border-white/[0.08]"
          />
          <span
            style={{ left: 32, top: 21 }}
            className="absolute -translate-x-1/2 -translate-y-1/2 w-[3px] h-[3px] rounded-full bg-white/30"
          />

          {/* Crisp pinpoint click flash at exact apex */}
          <span
            style={{ left: 32, top: 21 }}
            className="absolute w-1.5 h-1.5 rounded-full bg-white opacity-0 shadow-[0_0_10px_rgba(143,176,255,0.95)] animate-click-core-flash"
          />

          {/* First tap: razor-thin silver-white architectural wave */}
          <span
            style={{ left: 32, top: 21 }}
            className="absolute w-9 h-9 rounded-full border border-white/45 opacity-0 animate-click-ripple-1"
          />

          {/* Second tap: restrained glacier-cobalt resonance ring */}
          <span
            style={{ left: 32, top: 21 }}
            className="absolute w-11 h-11 rounded-full border border-[#7AA2FF]/75 opacity-0 shadow-[0_0_12px_rgba(94,139,255,0.28)] animate-click-ripple-2"
          />

          {/* Static precision reticle shown only when user prefers reduced motion */}
          <span
            style={{ left: 32, top: 21 }}
            className="hidden motion-reduce:block absolute -translate-x-1/2 -translate-y-1/2 w-8 h-8 rounded-full border border-[#7AA2FF]/40"
          />

          {/* Sculpted pearl-silver geometric studio pointer anchored at exact apex (5.2px, 2.8px) */}
          <svg
            width="26"
            height="26"
            viewBox="0 0 24 24"
            fill="none"
            style={{
              left: 26.8,
              top: 18.2,
              transformOrigin: '5.2px 2.8px',
            }}
            className="absolute animate-cursor-double-tap"
          >
            <defs>
              <linearGradient
                id="obsidianCursorPearl"
                x1="4.5"
                y1="3"
                x2="14"
                y2="19.5"
                gradientUnits="userSpaceOnUse"
              >
                <stop offset="0%" stopColor="#FFFFFF" />
                <stop offset="55%" stopColor="#EAEAF0" />
                <stop offset="100%" stopColor="#C4C4CF" />
              </linearGradient>
            </defs>
            <path
              d="M4.5 3.1C4.5 2.48 5.24 2.16 5.69 2.58L16.52 12.78C17.01 13.24 16.74 14.07 16.07 14.15L10.22 14.84C9.97 14.87 9.74 14.98 9.56 15.16L5.72 19.04C5.27 19.49 4.5 19.17 4.5 18.54V3.1Z"
              fill="url(#obsidianCursorPearl)"
              stroke="#08080A"
              strokeWidth="1.25"
              strokeLinejoin="round"
              paintOrder="stroke"
            />
          </svg>
        </div>

        {/* Crisp centered studio prompt matching the app heading scale */}
        <p className="relative mt-3 text-[16px] font-medium tracking-[-0.015em] leading-snug whitespace-nowrap text-zinc-100/92 antialiased">
          双击开始创意
        </p>
      </div>
    </motion.div>
  );
};
