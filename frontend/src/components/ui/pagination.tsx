import * as React from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { cn } from "@/lib/utils";

export interface PaginationProps {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  hasNext: boolean;
  hasPrevious: boolean;
  onPageChange: (page: number) => void;
  onPageSizeChange?: (pageSize: number) => void;
  pageSizeOptions?: number[];
  itemLabel?: string;
  singularItemLabel?: string;
  isLoading?: boolean;
  className?: string;
}

function resolvePaginationItemLabel(
  total: number,
  pluralLabel: string,
  singularLabel?: string
): string {
  if (total !== 1) return pluralLabel;
  if (singularLabel) return singularLabel;
  if (pluralLabel.endsWith("ies") && pluralLabel.length > 3) {
    return `${pluralLabel.slice(0, -3)}y`;
  }
  if (pluralLabel.endsWith("s") && pluralLabel.length > 1) {
    return pluralLabel.slice(0, -1);
  }
  return pluralLabel;
}

export function Pagination({
  page,
  pageSize,
  total,
  totalPages,
  hasNext,
  hasPrevious,
  onPageChange,
  onPageSizeChange,
  pageSizeOptions = [10, 20, 50],
  itemLabel = "items",
  singularItemLabel,
  isLoading = false,
  className,
}: PaginationProps) {
  const pageSizeSelectId = React.useId();
  const start = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const end = total === 0 ? 0 : Math.min(page * pageSize, total);
  const currentPage = totalPages === 0 ? 0 : page;
  const displayLabel = resolvePaginationItemLabel(
    total,
    itemLabel,
    singularItemLabel
  );

  return (
    <div
      className={cn(
        "flex flex-col gap-3 border-t border-border-subtle/80 bg-surface-subtle/40 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6",
        className
      )}
    >
      <p className="text-xs text-text-secondary tabular-nums">
        {total === 0
          ? `No ${itemLabel}`
          : `Showing ${start}–${end} of ${total} ${displayLabel}`}
      </p>
      <div className="flex flex-wrap items-center gap-3">
        {onPageSizeChange ? (
          <label
            htmlFor={pageSizeSelectId}
            className="flex items-center gap-2 text-xs text-text-secondary"
          >
            Rows per page
            <Select
              id={pageSizeSelectId}
              name="page_size"
              aria-label="Rows per page"
              value={String(pageSize)}
              onChange={(event) => onPageSizeChange(Number(event.target.value))}
              disabled={isLoading}
              className="h-8 w-20 px-2 text-xs"
            >
              {pageSizeOptions.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </Select>
          </label>
        ) : null}
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onPageChange(page - 1)}
            disabled={!hasPrevious || isLoading}
            aria-label="Previous page"
            leftIcon={
              <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
            }
          >
            Previous
          </Button>
          <span className="min-w-[88px] text-center text-xs font-medium text-text-body tabular-nums">
            Page {currentPage} of {totalPages}
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onPageChange(page + 1)}
            disabled={!hasNext || isLoading}
            aria-label="Next page"
            rightIcon={
              <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            }
          >
            Next
          </Button>
        </div>
      </div>
    </div>
  );
}
