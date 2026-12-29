import { useContext } from 'react';
import type { ComponentType, ContextType, ReactNode, Ref } from 'react';
import { ChevronRight, FileText, Folder, FolderOpen } from 'lucide-react';
import {
  Button as AriaButton,
  Tree as AriaTree,
  TreeItem as AriaTreeItem,
  TreeItemContent,
  TreeStateContext,
} from 'react-aria-components';
import type {
  Key,
  TreeProps as AriaTreeProps,
  TreeItemProps as AriaTreeItemProps,
} from 'react-aria-components';
import { cn } from '../../lib/utils';

type IconComponent = ComponentType<{
  className?: string;
  'aria-hidden'?: boolean | 'true' | 'false';
}>;

export interface TreeViewProps<T extends object> extends AriaTreeProps<T> {
  size?: 'sm' | 'md';
  showGuides?: boolean;
  ref?: Ref<HTMLDivElement>;
}

/**
 * BoardUI-style TreeView built on React Aria Tree/TreeItem with connected trunk
 * and curved branch guides, chevron rotation, and full keyboard navigation.
 */
export function TreeView<T extends object>({
  size = 'md',
  showGuides = true,
  selectionMode = 'single',
  renderEmptyState = () => 'No items.',
  className,
  ref,
  ...props
}: TreeViewProps<T>) {
  return (
    <AriaTree
      {...props}
      ref={ref}
      selectionMode={selectionMode}
      data-size={size}
      data-show-guides={showGuides}
      renderEmptyState={renderEmptyState}
      className={(state) =>
        cn(
          'group/tree-view flex w-full min-w-0 flex-col gap-0 rounded-2xl border border-[#e4e7eb] bg-white p-2 outline-none',
          'data-[empty]:px-4 data-[empty]:py-8 data-[empty]:text-center data-[empty]:text-xs data-[empty]:text-[#64748b]',
          'data-[focus-visible]:ring-2 data-[focus-visible]:ring-[#0064e0]/30',
          typeof className === 'function' ? className(state) : className,
        )
      }
    />
  );
}

export interface TreeViewItemProps<T extends object = object>
  extends Omit<AriaTreeItemProps<T>, 'textValue' | 'children'> {
  label: string;
  textValue?: string;
  icon?: IconComponent | null;
  expandedIcon?: IconComponent;
  iconClassName?: string;
  trailingContent?: ReactNode;
  children?: ReactNode;
  ref?: Ref<HTMLDivElement>;
}

export function TreeViewItem<T extends object = object>({
  label,
  textValue = label,
  icon,
  expandedIcon,
  iconClassName,
  trailingContent,
  children,
  className,
  style,
  ref,
  ...props
}: TreeViewItemProps<T>) {
  return (
    <AriaTreeItem
      {...props}
      ref={ref}
      textValue={textValue}
      style={(state) => ({
        paddingInlineStart: `calc(0.5rem + ${state.level - 1} * 1.25rem)`,
        ...(typeof style === 'function' ? style(state) : style),
      })}
      className={(state) =>
        cn(
          'relative flex min-h-9 min-w-0 cursor-pointer items-center gap-2 rounded-lg pe-2.5 text-[12px] text-[#0f172a] outline-none',
          'transition-[background-color,color] duration-150',
          'group-data-[size=sm]/tree-view:min-h-8 group-data-[size=sm]/tree-view:text-[11.5px]',
          (state.isHovered || state.isPressed || state.isFocusVisible) && !state.isDisabled && 'bg-[#f1f5f9]',
          state.isSelected && 'bg-[#eff6ff] font-medium text-[#0052b8]',
          state.isFocusVisible && 'ring-2 ring-inset ring-[#0064e0]/30',
          state.isDisabled && 'cursor-default text-[#94a3b8]',
          typeof className === 'function' ? className(state) : className,
        )
      }
    >
      <TreeItemContent>
        {({ hasChildItems, isExpanded, isDisabled, level, state, id }) => {
          const Icon =
            icon === null
              ? null
              : isExpanded && expandedIcon
                ? expandedIcon
                : icon ?? (hasChildItems ? (isExpanded ? FolderOpen : Folder) : FileText);

          return (
            <>
              <TreeGuides
                state={state}
                id={id}
                level={level}
                expanded={hasChildItems && isExpanded}
                branchWidth={hasChildItems ? 12 : 16}
              />
              <span className="flex shrink-0 items-center gap-1">
                {hasChildItems ? (
                  <AriaButton
                    slot="chevron"
                    isDisabled={isDisabled}
                    className="flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded text-[#64748b] outline-none transition-colors hover:text-[#0f172a]"
                  >
                    <ChevronRight
                      aria-hidden
                      className={cn(
                        'h-3.5 w-3.5 transition-transform duration-150',
                        isExpanded && 'rotate-90',
                      )}
                    />
                  </AriaButton>
                ) : (
                  <span aria-hidden className={cn('h-5 shrink-0', level > 1 ? 'w-2' : 'w-5')} />
                )}
                {Icon && (
                  <Icon
                    aria-hidden
                    className={cn(
                      'h-4 w-4 shrink-0',
                      hasChildItems ? 'text-[#475569]' : 'text-[#64748b]',
                      iconClassName,
                    )}
                  />
                )}
              </span>
              <span className="min-w-0 flex-1 truncate text-start font-medium">{label}</span>
              {trailingContent != null && (
                <span className="ms-auto shrink-0 text-[11px] text-[#64748b]">{trailingContent}</span>
              )}
            </>
          );
        }}
      </TreeItemContent>
      {children}
    </AriaTreeItem>
  );
}

export { Collection as TreeViewCollection } from 'react-aria-components';

type TreeState = NonNullable<ContextType<typeof TreeStateContext>>;

function TreeGuides({
  state,
  id,
  level,
  expanded,
  branchWidth,
}: {
  state: TreeState;
  id: Key;
  level: number;
  expanded: boolean;
  branchWidth: number;
}) {
  const node = state.collection.getItem(id);
  if (!node) return null;

  const continuingLevels: number[] = [];
  let ancestor = node.parentKey != null ? state.collection.getItem(node.parentKey) : null;
  let ancestorLevel = level - 1;
  while (ancestor) {
    if (ancestor.type === 'item') {
      if (ancestorLevel > 1 && ancestor.nextKey != null) continuingLevels.push(ancestorLevel - 2);
      ancestorLevel--;
    }
    ancestor = ancestor.parentKey != null ? state.collection.getItem(ancestor.parentKey) : null;
  }

  const axis = (depth: number) => `calc(1.125rem + ${depth} * 1.25rem)`;

  return (
    <span
      aria-hidden
      className="pointer-events-none absolute inset-0 text-[#cbd5e1] group-data-[show-guides=false]/tree-view:hidden"
    >
      {continuingLevels.map((depth) => (
        <span
          key={depth}
          className="absolute -inset-y-px w-px bg-current"
          style={{ insetInlineStart: axis(depth) }}
        />
      ))}
      {level > 1 && (
        <span
          className="absolute -inset-y-px"
          style={{ insetInlineStart: axis(level - 2), width: branchWidth }}
        >
          <span
            className="absolute start-0 top-0 w-px bg-current"
            style={{ bottom: 'calc(50% + 6px)' }}
          />
          <svg
            width={branchWidth}
            height="7"
            viewBox={`0 0 ${branchWidth} 7`}
            fill="none"
            className="absolute start-0"
            style={{ top: 'calc(50% - 6px)' }}
          >
            <path
              d={`M0.5 0 Q0.5 6 6.5 6 H${branchWidth - 0.5}`}
              stroke="currentColor"
              strokeWidth="1"
            />
          </svg>
          {node.nextKey != null && (
            <span
              className="absolute start-0 bottom-0 w-px bg-current"
              style={{ top: 'calc(50% - 6px)' }}
            />
          )}
        </span>
      )}
      {expanded && (
        <span
          className="absolute -bottom-px w-px bg-current"
          style={{ insetInlineStart: axis(level - 1), top: 'calc(50% + 8px)' }}
        />
      )}
    </span>
  );
}
