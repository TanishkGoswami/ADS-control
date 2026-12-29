import type {
  AnchorHTMLAttributes,
  ButtonHTMLAttributes,
  ComponentType,
  ReactNode,
  Ref,
} from 'react';
import { cn } from '../../lib/utils';

export type LinkButtonVariant = 'primary' | 'secondary';
export type LinkButtonSize = 'medium' | 'small' | 'xs';

type IconComponent = ComponentType<{
  className?: string;
  'aria-hidden'?: boolean | 'true' | 'false';
}>;

interface LinkButtonBaseProps {
  variant?: LinkButtonVariant;
  size?: LinkButtonSize;
  leadingIcon?: IconComponent;
  trailingIcon?: IconComponent;
  children?: ReactNode;
  className?: string;
  disabled?: boolean;
}

export interface LinkButtonAnchorProps
  extends LinkButtonBaseProps,
    Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'children' | 'className'> {
  href: string;
  ref?: Ref<HTMLAnchorElement>;
}

export interface LinkButtonButtonProps
  extends LinkButtonBaseProps,
    Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children' | 'className'> {
  href?: undefined;
  ref?: Ref<HTMLButtonElement>;
}

export type LinkButtonProps = LinkButtonAnchorProps | LinkButtonButtonProps;

const SIZE_STYLES: Record<LinkButtonSize, string> = {
  medium: 'text-[13px] font-medium leading-5',
  small: 'text-[12px] font-medium leading-4',
  xs: 'text-[11px] font-semibold leading-4',
};

const ICON_STYLES: Record<LinkButtonSize, string> = {
  medium: 'h-4 w-4 shrink-0',
  small: 'h-3.5 w-3.5 shrink-0',
  xs: 'h-3 w-3 shrink-0',
};

const VARIANT_STYLES: Record<LinkButtonVariant, string> = {
  primary: 'text-[#0064e0] active:text-[#004499] disabled:text-[#94a3b8] aria-disabled:text-[#94a3b8]',
  secondary: 'text-[#64748b] active:text-[#0f172a] disabled:text-[#94a3b8] aria-disabled:text-[#94a3b8]',
};

/**
 * BoardUI-style inline LinkButton: no container, just label + optional icons with hover underline.
 * Renders an `<a>` when `href` is passed, otherwise a `<button>`.
 */
export function LinkButton({
  variant = 'primary',
  size = 'small',
  leadingIcon: Leading,
  trailingIcon: Trailing,
  children,
  className,
  disabled = false,
  ...props
}: LinkButtonProps) {
  const classes = cn(
    'inline-flex items-center justify-center gap-1 whitespace-nowrap select-none cursor-pointer rounded-sm',
    'underline-offset-[3px] hover:underline transition-colors duration-150 outline-none',
    'focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[#0064e0]/30',
    'disabled:cursor-not-allowed disabled:no-underline aria-disabled:cursor-not-allowed aria-disabled:no-underline',
    SIZE_STYLES[size],
    VARIANT_STYLES[variant],
    className,
  );

  const content = (
    <>
      {Leading ? <Leading className={ICON_STYLES[size]} aria-hidden /> : null}
      {children !== undefined && children !== null ? <span>{children}</span> : null}
      {Trailing ? <Trailing className={ICON_STYLES[size]} aria-hidden /> : null}
    </>
  );

  if (props.href !== undefined) {
    const { ref, href, ...anchorProps } = props as LinkButtonAnchorProps;
    return (
      <a
        ref={ref}
        href={disabled ? undefined : href}
        aria-disabled={disabled || undefined}
        className={classes}
        {...anchorProps}
      >
        {content}
      </a>
    );
  }

  const { ref, type = 'button', ...buttonProps } = props as LinkButtonButtonProps;
  return (
    <button ref={ref} type={type} disabled={disabled} className={classes} {...buttonProps}>
      {content}
    </button>
  );
}
