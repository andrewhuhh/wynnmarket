import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Developer API Retired - Wynncraft Market",
  description:
    "The Wynncraft Market Price Estimate API has been retired.",
};

export default function DevelopersPage() {
  return (
    <main className="min-h-screen py-10">
      <div className="mx-auto max-w-2xl space-y-4">
        <h1 className="text-2xl font-bold">Price Estimate API Retired</h1>
        <p className="text-muted-foreground">
          The programmatic price estimate API is no longer available. Model data
          is distributed directly to supported clients instead.
        </p>
      </div>
    </main>
  );
}
