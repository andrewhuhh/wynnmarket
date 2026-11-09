import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

export function PoolContentSkeleton() {
  return (
    <div className="grid grid-cols-1 gap-4">
      {Array.from({ length: 4 }).map((_, index) => (
        <Card key={index} className="gap-0 overflow-hidden py-0">
          <div className="flex flex-col gap-2 border-b px-4 py-4 sm:flex-row sm:items-end sm:justify-between">
            <div className="space-y-2">
              <Skeleton className="h-6 w-40" />
              <Skeleton className="h-3 w-24" />
            </div>
            <div className="space-y-2 sm:text-right">
              <Skeleton className="h-3 w-28 sm:ml-auto" />
              <Skeleton className="h-5 w-36 sm:ml-auto" />
            </div>
          </div>
          <div className="grid grid-cols-[2.5rem_1fr_auto] items-center gap-x-3 border-b border-border/60 bg-muted/30 px-4 py-2">
            <span className="sr-only">Icon</span>
            <Skeleton className="h-3 w-10" />
            <Skeleton className="h-3 w-16 justify-self-end" />
          </div>
          <div className="space-y-0">
            {Array.from({ length: 3 }).map((__, row) => (
              <div
                key={row}
                className="grid grid-cols-[2.5rem_1fr_auto] items-center gap-x-3 border-b border-border/40 px-4 py-2.5 last:border-b-0"
              >
                <Skeleton className="size-10 rounded-sm" />
                <div className="space-y-1.5">
                  <Skeleton className="h-4 w-28" />
                  <Skeleton className="h-3 w-16" />
                </div>
                <Skeleton className="h-4 w-24 justify-self-end" />
              </div>
            ))}
          </div>
        </Card>
      ))}
    </div>
  );
}
