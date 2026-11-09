import type { Metadata } from "next";
import { NotFoundPage } from "@/components/layout/not-found-page";

export const metadata: Metadata = {
  title: "Page not found",
  description: "The page you requested could not be found on Wynncraft Market.",
  robots: { index: false, follow: false },
};

export default function NotFound() {
  return (
    <NotFoundPage
      title="Page not found"
      description={
        <p>
          That URL does not match anything on Wynncraft Market. The page may have moved, or the
          link could be outdated.
        </p>
      }
    />
  );
}
