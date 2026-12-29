import { Children, Fragment, isValidElement } from 'react';
import type { ComponentType, ReactNode, Ref } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import { cn } from '../../lib/utils';

type IconComponent = ComponentType<{
  className?: string;
  'aria-hidden'?: boolean | 'true' | 'false';
}>;

export interface BreadcrumbProps {
  children: ReactNode;
  'aria-label'?: string;
  className?: string;
  ref?: Ref<HTMLElement>;
}

/**
 * BoardUI-style Breadcrumb navigation with automatic chevron separators.
 */
export function Breadcrumb({
  children,
  'aria-label': ariaLabel = 'Breadcrumb',
  className,
  ref,
}: BreadcrumbProps) {
  const items = Children.toArray(children).filter(isValidElement);

  return (
    <nav
      ref={ref}
      aria-label={ariaLabel}
      className={cn(
        'flex w-full items-center overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden',
        className,
      )}
    >
      <ol className="flex items-center gap-2 px-0.5">
        {items.map((item, index) => (
          <Fragment key={item.key ?? index}>
            {index > 0 && <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[#94a3b8]" aria-hidden />}
            {item}
          </Fragment>
        ))}
      </ol>
    </nav>
  );
}

export interface BreadcrumbItemProps {
  children?: ReactNode;
  icon?: IconComponent;
  href?: string;
  onClick?: () => void;
  current?: boolean;
  className?: string;
}

export function BreadcrumbItem({
  children,
  icon: Icon,
  href,
  onClick,
  current = false,
  className,
}: BreadcrumbItemProps) {
  const content = (
    <>
      {Icon && <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden />}
      <span>{children}</span>
    </>
  );

  if (current) {
    return (
      <li
        aria-current="page"
        className={cn(
          'flex items-center gap-1.5 text-[12px] font-semibold whitespace-nowrap text-[#0f172a]',
          className,
        )}
      >
        {content}
      </li>
    );
  }

  const interactiveClass = cn(
    '-mx-1 flex items-center gap-1.5 rounded-md px-1.5 py-0.5 text-[12px] font-medium whitespace-nowrap text-[#64748b]',
    'transition-colors duration-150 outline-none hover:bg-[#e9edf2] hover:text-[#0f172a]',
    'focus-visible:ring-2 focus-visible:ring-[#0064e0]/25',
    className,
  );

  return (
    <li className="flex items-center">
      {href ? (
        <Link to={href} className={interactiveClass}>
          {content}
        </Link>
      ) : (
        <button type="button" onClick={onClick} className={cn('cursor-pointer', interactiveClass)}>
          {content}
        </button>
      )}
    </li>
  );
}
