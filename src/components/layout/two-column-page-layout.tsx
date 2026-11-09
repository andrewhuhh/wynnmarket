"use client";

import type { ReactNode } from "react";
import { SidebarColumn } from "@/components/layout/sidebar-column";
import { cn } from "@/lib/utils";

interface TwoColumnPageLayoutProps {
  header: ReactNode;
  sidebar?: ReactNode;
  layoutClassName?: string;
  mainClassName?: string;
  children: ReactNode;
}

export function TwoColumnPageLayout({
  header,
  sidebar,
  layoutClassName,
  mainClassName,
  children,
}: TwoColumnPageLayoutProps) {
  const hasSidebar = Boolean(sidebar);

  return (
    <div className="py-6 pb-20 md:py-8">
      <div
        className={cn(
          hasSidebar &&
            "grid grid-cols-1 gap-8 xl:grid-cols-[minmax(0,56rem)_320px] xl:justify-center xl:gap-8",
          layoutClassName
        )}
      >
        <div className={cn("min-w-0 xl:order-0 xl:max-w-4xl", mainClassName)}>
          {header}
          {children}
        </div>
        {hasSidebar ? <SidebarColumn>{sidebar}</SidebarColumn> : null}
      </div>
    </div>
  );
}
