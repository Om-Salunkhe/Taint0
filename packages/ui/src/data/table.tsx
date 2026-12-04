"use client";

import * as React from "react";
import {
  useReactTable,
  getCoreRowModel,
  getSortedRowModel,
  getExpandedRowModel,
  flexRender,
  type ColumnDef,
  type Row,
  type RowData,
  type SortingState,
  type ExpandedState,
} from "@tanstack/react-table";
import {
  AnimatePresence,
  motion,
  useReducedMotion,
  type Variants,
} from "framer-motion";
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronRight } from "lucide-react";
import { cn } from "../utils";

export type { ColumnDef };

declare module "@tanstack/react-table" {
  interface ColumnMeta<TData extends RowData, TValue> {
    align?: "left" | "right";
    className?: string;
  }
}

export interface DataTableProps<TData> {
  columns: ColumnDef<TData, unknown>[];
  data: TData[];
  keyExtractor?: (row: TData) => string;
  renderSubComponent?: (props: { row: TData }) => React.ReactNode;
  emptyState?: React.ReactNode;
  onRowClick?: (row: TData) => void;
  isLoading?: boolean;
  skeletonRows?: number;
  ariaLabel?: string;
  scrollOnExpand?: boolean;
  scrollOffset?: number;
  className?: string;
}

const EXPAND_DURATION = 0.28;
const EASE_OUT = [0.22, 1, 0.36, 1] as const;
const SCROLL_PADDING = 16;

const panelVariants: Variants = {
  collapsed: { height: 0, opacity: 0 },
  open: { height: "auto", opacity: 1 },
};

function getScrollParent(el: HTMLElement | null): HTMLElement | null {
  let node = el?.parentElement ?? null;
  while (node && node !== document.body && node !== document.documentElement) {
    const { overflowY } = getComputedStyle(node);
    const scrollable =
      overflowY === "auto" || overflowY === "scroll" || overflowY === "overlay";
    if (scrollable && node.scrollHeight > node.clientHeight + 1) return node;
    node = node.parentElement;
  }
  return null;
}

function scrollExpandedIntoView(
  rowEl: HTMLElement,
  contentEl: HTMLElement,
  topOffset: number,
  behavior: ScrollBehavior,
) {
  const scroller = getScrollParent(rowEl);
  const bounds = scroller
    ? scroller.getBoundingClientRect()
    : { top: 0, bottom: window.innerHeight };

  const viewTop = bounds.top + topOffset;
  const viewBottom = bounds.bottom - SCROLL_PADDING;
  const rowTop = rowEl.getBoundingClientRect().top;
  const contentBottom = contentEl.getBoundingClientRect().bottom;

  let delta = 0;
  if (contentBottom - rowTop > viewBottom - viewTop) {
    delta = rowTop - viewTop;
  } else if (contentBottom > viewBottom) {
    delta = contentBottom - viewBottom;
  } else if (rowTop < viewTop) {
    delta = rowTop - viewTop;
  }

  if (Math.abs(delta) < 1) return;
  if (scroller) scroller.scrollBy({ top: delta, behavior });
  else window.scrollBy({ top: delta, behavior });
}

const INTERACTIVE_SELECTOR =
  "a,button,input,select,textarea,label,summary,[role='button'],[role='link'],[data-no-row-click]";

function isInteractiveTarget(target: EventTarget | null) {
  return (
    target instanceof Element && target.closest(INTERACTIVE_SELECTOR) !== null
  );
}

function SortIcon({ state }: { state: false | "asc" | "desc" }) {
  if (state === "asc") return <ArrowUp className="text-brand-muted h-3 w-3" />;
  if (state === "desc")
    return <ArrowDown className="text-brand-muted h-3 w-3" />;
  return (
    <ArrowUpDown className="h-3 w-3 opacity-40 transition-opacity group-hover/sort:opacity-100" />
  );
}

interface DataTableRowProps<TData> {
  row: Row<TData>;
  canExpand: boolean;
  rowIsActionable: boolean;
  renderSubComponent?: (props: { row: TData }) => React.ReactNode;
  onActivate: (row: Row<TData>) => void;
  scrollOnExpand: boolean;
  scrollOffset: number;
  reduceMotion: boolean;
}

function DataTableRow<TData>({
  row,
  canExpand,
  rowIsActionable,
  renderSubComponent,
  onActivate,
  scrollOnExpand,
  scrollOffset,
  reduceMotion,
}: DataTableRowProps<TData>) {
  const rowRef = React.useRef<HTMLTableRowElement>(null);
  const panelRef = React.useRef<HTMLDivElement>(null);
  const rafRef = React.useRef<number | null>(null);
  const detailId = `${React.useId()}-detail`;
  const isExpanded = row.getIsExpanded();

  const stopFollowing = React.useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, []);

  React.useEffect(() => stopFollowing, [stopFollowing]);

  const followExpansion = React.useCallback(() => {
    if (!scrollOnExpand) return;
    stopFollowing();

    const run = () => {
      if (!rowRef.current || !panelRef.current) return;
      scrollExpandedIntoView(
        rowRef.current,
        panelRef.current,
        scrollOffset,
        "instant" as ScrollBehavior,
      );
    };

    if (reduceMotion) {
      run();
      return;
    }

    const endAt = performance.now() + EXPAND_DURATION * 1000 + 120;
    const tick = () => {
      run();
      rafRef.current =
        performance.now() < endAt ? requestAnimationFrame(tick) : null;
    };
    rafRef.current = requestAnimationFrame(tick);
  }, [scrollOnExpand, scrollOffset, reduceMotion, stopFollowing]);

  const duration = reduceMotion ? 0 : EXPAND_DURATION;

  return (
    <React.Fragment>
      <tr
        ref={rowRef}
        tabIndex={rowIsActionable ? 0 : undefined}
        aria-expanded={canExpand ? isExpanded : undefined}
        aria-controls={canExpand && isExpanded ? detailId : undefined}
        onClick={(e) => {
          if (isInteractiveTarget(e.target)) return;
          onActivate(row);
        }}
        onKeyDown={(e) => {
          if (e.target !== e.currentTarget) return;
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onActivate(row);
          }
        }}
        className={cn(
          "group outline-none transition-colors duration-150",
          rowIsActionable && "cursor-pointer",
          "hover:bg-surface-elevated/60 focus-visible:bg-surface-elevated/60",
          isExpanded && "bg-surface-elevated/60",
        )}
      >
        {row.getVisibleCells().map((cell, i) => {
          const meta = cell.column.columnDef.meta;
          return (
            <td
              key={cell.id}
              className={cn(
                "text-foreground-secondary px-5 py-4",
                meta?.align === "right" && "text-right",
                meta?.className,
                i === 0 &&
                  "relative before:absolute before:inset-y-0 before:left-0 before:w-0.5 before:bg-brand before:transition-opacity before:content-['']",
                i === 0 &&
                  (isExpanded
                    ? "before:opacity-100"
                    : "before:opacity-0 group-focus-visible:before:opacity-100"),
              )}
            >
              {flexRender(cell.column.columnDef.cell, cell.getContext())}
            </td>
          );
        })}
      </tr>

      <AnimatePresence initial={false}>
        {isExpanded && renderSubComponent && (
          <motion.tr key="detail" id={detailId}>
            <td
              colSpan={row.getVisibleCells().length}
              className="border-line-subtle bg-surface-inset/60 border-t p-0"
            >
              <motion.div
                ref={panelRef}
                variants={panelVariants}
                initial="collapsed"
                animate="open"
                exit="collapsed"
                transition={{
                  height: { duration, ease: EASE_OUT },
                  opacity: { duration: duration * 0.8, ease: "easeOut" },
                }}
                onAnimationStart={(definition) => {
                  if (definition === "open") followExpansion();
                }}
                onAnimationComplete={(definition) => {
                  if (definition === "open") stopFollowing();
                }}
                className="overflow-hidden"
              >
                <div className="p-5">
                  {renderSubComponent({ row: row.original })}
                </div>
              </motion.div>
            </td>
          </motion.tr>
        )}
      </AnimatePresence>
    </React.Fragment>
  );
}

export function DataTable<TData>({
  columns,
  data,
  keyExtractor,
  renderSubComponent,
  emptyState,
  onRowClick,
  isLoading = false,
  skeletonRows = 5,
  ariaLabel,
  scrollOnExpand = true,
  scrollOffset = SCROLL_PADDING,
  className = "",
}: DataTableProps<TData>) {
  const [sorting, setSorting] = React.useState<SortingState>([]);
  const [expanded, setExpanded] = React.useState<ExpandedState>({});
  const reduceMotion = useReducedMotion() ?? false;

  const canExpand = Boolean(renderSubComponent);

  const table = useReactTable({
    data,
    columns,
    state: { sorting, expanded },
    onSortingChange: setSorting,
    onExpandedChange: setExpanded,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getExpandedRowModel: getExpandedRowModel(),
    getRowCanExpand: () => canExpand,
    getRowId: keyExtractor ? (row) => keyExtractor(row) : undefined,
  });

  if (!isLoading && data.length === 0 && emptyState) {
    return <>{emptyState}</>;
  }

  const rowAction = (row: Row<TData>) => {
    if (onRowClick) onRowClick(row.original);
    else if (canExpand) row.toggleExpanded();
  };
  const rowIsActionable = Boolean(onRowClick) || canExpand;

  return (
    <div className={cn("w-full min-w-0 overflow-x-auto", className)}>
      <table
        aria-label={ariaLabel}
        aria-busy={isLoading || undefined}
        className="w-full border-collapse text-left text-sm"
      >
        <thead>
          {table.getHeaderGroups().map((headerGroup) => (
            <tr key={headerGroup.id} className="border-line border-b">
              {headerGroup.headers.map((header) => {
                const canSort = header.column.getCanSort();
                const sorted = header.column.getIsSorted();
                const align = header.column.columnDef.meta?.align;
                const content = header.isPlaceholder
                  ? null
                  : flexRender(
                      header.column.columnDef.header,
                      header.getContext(),
                    );

                return (
                  <th
                    key={header.id}
                    scope="col"
                    aria-sort={
                      sorted === "asc"
                        ? "ascending"
                        : sorted === "desc"
                          ? "descending"
                          : canSort
                            ? "none"
                            : undefined
                    }
                    className={cn(
                      "text-muted px-5 py-3.5 text-xs font-medium whitespace-nowrap",
                      align === "right" && "text-right",
                      header.column.columnDef.meta?.className,
                    )}
                  >
                    {canSort && !header.isPlaceholder ? (
                      <button
                        type="button"
                        onClick={header.column.getToggleSortingHandler()}
                        className={cn(
                          "group/sort hover:text-foreground focus-visible:ring-brand/40 -mx-1.5 flex items-center gap-1.5 rounded px-1.5 py-0.5 transition-colors select-none focus-visible:ring-2 focus-visible:outline-none",
                          align === "right" && "ml-auto",
                          sorted && "text-foreground",
                        )}
                      >
                        {content}
                        <SortIcon state={sorted} />
                      </button>
                    ) : (
                      content
                    )}
                  </th>
                );
              })}
            </tr>
          ))}
        </thead>

        <tbody className="divide-line-subtle divide-y">
          {isLoading
            ? Array.from({ length: skeletonRows }).map((_, i) => (
                <tr key={`skeleton-${i}`}>
                  {table.getVisibleLeafColumns().map((col) => (
                    <td key={col.id} className="px-5 py-4">
                      <div
                        className="bg-tint/[0.06] h-4 w-3/4 animate-pulse rounded"
                        aria-hidden
                      />
                    </td>
                  ))}
                </tr>
              ))
            : table
                .getRowModel()
                .rows.map((row) => (
                  <DataTableRow
                    key={row.id}
                    row={row}
                    canExpand={canExpand}
                    rowIsActionable={rowIsActionable}
                    renderSubComponent={renderSubComponent}
                    onActivate={rowAction}
                    scrollOnExpand={scrollOnExpand}
                    scrollOffset={scrollOffset}
                    reduceMotion={reduceMotion}
                  />
                ))}
        </tbody>
      </table>
    </div>
  );
}

export function RowExpandToggle({
  isExpanded,
  onToggleAction,
}: {
  isExpanded: boolean;
  onToggleAction: () => void;
}) {
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onToggleAction();
      }}
      aria-expanded={isExpanded}
      aria-label={isExpanded ? "Collapse row" : "Expand row"}
      className="text-muted hover:bg-tint/[0.08] hover:text-foreground focus-visible:ring-brand/40 flex h-7 w-7 items-center justify-center rounded-md transition-colors focus-visible:ring-2 focus-visible:outline-none"
    >
      <ChevronRight
        className={cn(
          "h-4 w-4 transition-transform duration-200",
          isExpanded && "rotate-90",
        )}
      />
    </button>
  );
}
