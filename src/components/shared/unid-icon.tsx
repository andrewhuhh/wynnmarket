import { Lock } from "lucide-react";
import { cn } from "@/lib/utils";

export function UnidIcon({ className }: { className?: string }) {
  return <Lock aria-hidden="true" className={cn("inline-block size-3 shrink-0", className)} />;
}
