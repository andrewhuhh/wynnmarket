import {
  FALLBACK_EMERALDS_PER_SILVERBULL_SHARE,
  getLatestSilverbullSharePrice,
} from "@/lib/silverbull";
import { CurrencyProvider } from "@/lib/currency";

export async function AsyncCurrencyProvider({ children }: { children: React.ReactNode }) {
  const silverbullSharePrice = await getLatestSilverbullSharePrice();
  const emeraldsPerSilverbullShare =
    silverbullSharePrice?.emeralds_per_share ?? FALLBACK_EMERALDS_PER_SILVERBULL_SHARE;

  return (
    <CurrencyProvider
      emeraldsPerSilverbullShare={emeraldsPerSilverbullShare}
      silverbullSharePriceUpdatedAt={silverbullSharePrice?.logged_at ?? null}
    >
      {children}
    </CurrencyProvider>
  );
}
