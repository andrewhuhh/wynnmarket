"use client";

import type { ReactNode } from "react";

interface SidebarColumnProps {
  children: ReactNode;
}

export function SidebarColumn({ children }: SidebarColumnProps) {
  return (
    <div className="hidden xl:block xl:min-w-0 xl:pt-[7.5rem]">
      <div className="xl:sticky xl:top-[var(--sidebar-sticky-top,2rem)] xl:self-start">{children}</div>
    </div>
  );
}
