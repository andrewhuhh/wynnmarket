import { PoolContentSkeleton } from "@/components/pool/pool-content-skeleton";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

interface PoolPageLoadingProps {
  titleWidth?: string;
}

export function PoolPageLoading({ titleWidth = "w-56" }: PoolPageLoadingProps) {
  return (
    <div className="py-4 pb-20">
      <header className="space-y-3 pt-6 pb-4 md:mb-4">
        <Skeleton className={cn("h-10", titleWidth)} />
        <Skeleton className="h-4 w-full max-w-md" />
        <div className="flex gap-2">
          <Skeleton className="h-9 w-24 rounded-md" />
          <Skeleton className="h-9 w-9 rounded-md sm:w-32" />
          <Skeleton className="h-9 w-9 rounded-md sm:w-36" />
          <Skeleton className="h-9 w-9 rounded-md sm:w-28" />
        </div>
      </header>

      <div className="grid grid-cols-1 gap-8 xl:grid-cols-[1fr_320px]">
        <div className="min-w-0 xl:order-0">
          <Skeleton className="mb-6 h-8 w-48" />
          <PoolContentSkeleton />
        </div>

        <div className="hidden space-y-6 xl:block">
          <div className="hidden space-y-3 xl:block">
            <div className="flex items-center justify-between">
              <Skeleton className="h-4 w-20" />
              <Skeleton className="h-4 w-4 rounded-sm" />
            </div>
            <Skeleton className="h-9 w-full rounded-md" />
            <Skeleton className="h-9 w-full rounded-md" />
            <Skeleton className="h-9 w-full rounded-md" />
            <div className="flex items-center justify-between">
              <Skeleton className="h-4 w-16" />
              <Skeleton className="h-4 w-4 rounded-sm" />
            </div>
            <Skeleton className="h-[68px] w-full rounded-lg" />
            <Skeleton className="h-[132px] w-full rounded-lg" />
          </div>
        </div>
      </div>
    </div>
  );
}
