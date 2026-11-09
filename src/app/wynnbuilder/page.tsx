import type { Metadata } from "next";
import { Suspense } from "react";
import { WynnbuilderImport } from "@/components/wynnbuilder/wynnbuilder-import";
import { Skeleton } from "@/components/ui/skeleton";

export const revalidate = 3600;

export const metadata: Metadata = {
  title: "Wynnbuilder Import - WynnMarket",
  description: "Decode Wynnbuilder links and map items to market prices.",
};

function WynnbuilderPageSkeleton() {
  return (
    <div className="mx-auto flex min-h-screen w-full max-w-5xl flex-col gap-6 py-10">
      <div className="space-y-2">
        <Skeleton className="h-9 w-64" />
        <Skeleton className="h-5 w-96" />
      </div>
      <div className="flex w-full flex-col gap-6">
        <Skeleton className="h-64 w-full" />
      </div>
    </div>
  );
}

export default function WynnbuilderPage() {
  return (
    <Suspense fallback={<WynnbuilderPageSkeleton />}>
      <WynnbuilderImport />
    </Suspense>
  );
}
