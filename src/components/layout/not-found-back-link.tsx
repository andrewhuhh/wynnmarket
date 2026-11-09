"use client";

import { ArrowLeft } from "lucide-react";
import { buttonVariants } from "@/components/ui/button-variants";
import { cn } from "@/lib/utils";

export function NotFoundBackLink() {
  return (
    <button
      type="button"
      onClick={() => window.history.back()}
      className={cn(
        buttonVariants({ variant: "ghost" }),
        "mt-4 w-fit gap-2 px-0 text-muted-foreground hover:bg-transparent hover:text-foreground"
      )}
    >
      <ArrowLeft className="size-4" aria-hidden="true" />
      Go back
    </button>
  );
}
