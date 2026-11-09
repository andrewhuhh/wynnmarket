"use client";

import type { ReactNode } from "react";
import { AppNavigation } from "@/components/layout/app-navigation";
import { TwoColumnPageLayout } from "@/components/layout/two-column-page-layout";

interface PoolPageLayoutProps {
  title: string;
  subtitle?: ReactNode;
  wideContent?: boolean;
  sidebar?: ReactNode;
  children: ReactNode;
}

export function PoolPageLayout({
  title,
  subtitle,
  wideContent = false,
  sidebar,
  children,
}: PoolPageLayoutProps) {
  return (
    <TwoColumnPageLayout
      layoutClassName={
        wideContent
          ? "xl:grid-cols-[minmax(0,1fr)_320px]"
          : undefined
      }
      mainClassName={wideContent ? "xl:max-w-none" : undefined}
      header={
        <header className="pt-6 pb-4 text-left md:mb-4">
          <h1 className="mb-2 text-3xl font-bold text-primary sm:text-4xl">{title}</h1>
          {subtitle ? (
            <p className="text-muted-foreground text-pretty">{subtitle}</p>
          ) : null}
          <AppNavigation className="mt-4 xl:hidden" showTitle={false} />
        </header>
      }
      sidebar={sidebar}
    >
      {children}
    </TwoColumnPageLayout>
  );
}
