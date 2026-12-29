'use client';

import React, { useRef } from 'react';
import { cn } from '@/lib/utils';

interface SpotlightGlassCardProps extends React.HTMLAttributes<HTMLDivElement> {
  children: React.ReactNode;
  tilt?: boolean;
  beam?: boolean;
  innerClassName?: string;
}

/**
 * Pointer-tracking champagne-gold spotlight glass surface with optional subtle
 * 3D tilt (max 4 deg) and orbiting animated gold beam border.
 */
export function SpotlightGlassCard({
  children,
  tilt = false,
  beam = false,
  className,
  innerClassName,
  ...rest
}: SpotlightGlassCardProps) {
  const cardRef = useRef<HTMLDivElement>(null);

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const el = cardRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    el.style.setProperty('--mx', `${x}px`);
    el.style.setProperty('--my', `${y}px`);
    el.style.setProperty('--spot-opacity', '1');

    if (tilt && window.matchMedia('(hover: hover) and (prefers-reduced-motion: no-preference)').matches) {
      const px = x / rect.width - 0.5;
      const py = y / rect.height - 0.5;
      const rx = (-py * 6).toFixed(2); // capped ~3 deg
      const ry = (px * 6).toFixed(2);
      el.style.transform = `perspective(1200px) rotateX(${rx}deg) rotateY(${ry}deg)`;
    }
  };

  const handleMouseLeave = () => {
    const el = cardRef.current;
    if (!el) return;
    el.style.setProperty('--spot-opacity', '0');
    if (tilt) {
      el.style.transform = 'perspective(1200px) rotateX(0deg) rotateY(0deg)';
    }
  };

  const innerContent = (
    <div
      ref={cardRef}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      className={cn(
        'relative overflow-hidden rounded-[inherit] luxury-glass',
        innerClassName
      )}
      style={{
        ['--mx' as string]: '50%',
        ['--my' as string]: '50%',
        ['--spot-opacity' as string]: '0',
        willChange: tilt ? 'transform' : undefined,
      }}
    >
      {/* Pointer-following radial champagne-gold spotlight */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 transition-opacity duration-300"
        style={{
          opacity: 'var(--spot-opacity)',
          background:
            'radial-gradient(380px circle at var(--mx) var(--my), rgba(212, 175, 55, 0.14), rgba(246, 226, 179, 0.04) 40%, transparent 72%)',
        }}
      />
      <div className="relative z-10">{children}</div>
    </div>
  );

  if (beam) {
    return (
      <div className={cn('beam-border rounded-3xl', className)} {...rest}>
        {innerContent}
      </div>
    );
  }

  return (
    <div className={cn('rounded-3xl', className)} {...rest}>
      {innerContent}
    </div>
  );
}
