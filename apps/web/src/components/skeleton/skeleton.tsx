import type { CSSProperties, ReactNode } from 'react';
import { cn } from '../../lib/utils';

export type SkeletonShape = 'rect' | 'text' | 'circle';

const SHAPE_CLASSES: Record<SkeletonShape, string> = {
  rect: 'rounded-xl',
  text: 'rounded-md',
  circle: 'rounded-full',
};

const FADE = 'transition-[opacity,filter] duration-300 ease-out motion-reduce:transition-none';

export interface SkeletonProps {
  /** `rect` (radius 12, default), `text` (radius 6), or `circle`. */
  shape?: SkeletonShape;
  /** With children: reveal real content once true with a smooth cross-fade. */
  isLoaded?: boolean;
  className?: string;
  style?: CSSProperties;
  children?: ReactNode;
}

/**
 * BoardUI-style Skeleton placeholder with smooth shimmer wave (`.bui-skeleton`).
 * Mark loading containers with `aria-busy`.
 */
export function Skeleton({
  shape = 'rect',
  isLoaded = false,
  className,
  style,
  children,
}: SkeletonProps) {
  if (children === undefined) {
    return (
      <span
        aria-hidden
        className={cn('bui-skeleton relative block bg-[#0f172a]/[0.07]', SHAPE_CLASSES[shape], className)}
        style={style}
      />
    );
  }

  return (
    <span className={cn('relative block', className)} style={style}>
      <span
        aria-hidden={!isLoaded || undefined}
        className={cn('block', FADE, isLoaded ? 'opacity-100 blur-0' : 'opacity-0 motion-safe:blur-[4px]')}
      >
        {children}
      </span>
      <span
        aria-hidden
        className={cn(
          'bui-skeleton pointer-events-none absolute inset-0 block bg-[#0f172a]/[0.07]',
          SHAPE_CLASSES[shape],
          FADE,
          isLoaded && 'opacity-0',
        )}
      />
    </span>
  );
}

export interface SkeletonTextProps {
  lines?: number;
  lineClassName?: string;
  className?: string;
}

export function SkeletonText({ lines = 3, lineClassName = 'h-3.5', className }: SkeletonTextProps) {
  return (
    <span aria-hidden className={cn('flex w-full flex-col gap-2.5', className)}>
      {Array.from({ length: lines }, (_, index) => (
        <Skeleton
          key={index}
          shape="text"
          className={cn(lineClassName, index === lines - 1 && lines > 1 ? 'w-3/5' : 'w-full')}
        />
      ))}
    </span>
  );
}
