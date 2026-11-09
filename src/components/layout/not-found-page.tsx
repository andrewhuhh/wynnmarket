import Link from "next/link";
import type { ReactNode } from "react";
import { Gem, Home, Shield } from "lucide-react";
import { NotFoundBackLink } from "@/components/layout/not-found-back-link";
import { buttonVariants } from "@/components/ui/button-variants";
import { cn } from "@/lib/utils";

interface NotFoundPageProps {
  title: string;
  description: ReactNode;
  /** Shown in a pill when the user was looking for a specific item. */
  subjectLabel?: string | null;
}

export function NotFoundPage({ title, description, subjectLabel }: NotFoundPageProps) {
  return (
    <div className="mx-auto flex min-h-[calc(100vh-12rem)] max-w-2xl flex-col justify-center py-16">
      <p className="text-sm font-medium uppercase tracking-widest text-muted-foreground">
        Error 404
      </p>
      <h1 className="mt-2 text-4xl font-bold text-primary text-balance">{title}</h1>
      {subjectLabel ? (
        <p className="mt-3 inline-flex w-fit max-w-full items-center rounded-md border border-border bg-muted/40 px-3 py-1.5 text-sm font-medium text-foreground">
          <span className="truncate">{subjectLabel}</span>
        </p>
      ) : null}
      <div className="mt-4 space-y-3 text-muted-foreground text-pretty">{description}</div>

      <div className="mt-8 flex flex-wrap gap-3">
        <Link href="/" className={cn(buttonVariants(), "gap-2")}>
          <Home className="size-4" aria-hidden="true" />
          Browse market
        </Link>
        <Link href="/lootpools" className={cn(buttonVariants({ variant: "outline" }), "gap-2")}>
          <Gem className="size-4" aria-hidden="true" />
          Loot pools
        </Link>
        <Link href="/raidpools" className={cn(buttonVariants({ variant: "outline" }), "gap-2")}>
          <Shield className="size-4" aria-hidden="true" />
          Raid pools
        </Link>
      </div>

      <NotFoundBackLink />
    </div>
  );
}
