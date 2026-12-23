"use client";

import { PriceChart, type TimeRange } from "@/components/shared/price/price-chart";
import type { PriceDataPoint } from "../types";

interface ItemPriceChartSectionProps {
  history: PriceDataPoint[];
  timeRange: TimeRange;
  onTimeRangeChange: (range: TimeRange) => void;
  isHistoryLoading: boolean;
  seriesKeys: string[];
  showUnidentifiedSeries: boolean;
  referenceValues?: Array<{ key: string; value: number; label: string; color: string }>;
}

export const ItemPriceChartSection = ({
  history,
  timeRange,
  onTimeRangeChange,
  isHistoryLoading,
  seriesKeys,
  showUnidentifiedSeries,
  referenceValues,
}: ItemPriceChartSectionProps) => {
  return (
    <section className="mb-10">
      <PriceChart
        data={history}
        timeRange={timeRange}
        onTimeRangeChange={onTimeRangeChange}
        isLoading={isHistoryLoading}
        seriesKeys={seriesKeys}
        pairedSeriesKeys={{
          average_mid_80_percent_price: [
            "average_p50_ema_price",
          ],
          ...(showUnidentifiedSeries
            ? {
                unidentified_average_mid_80_percent_price: [
                  "unidentified_average_p50_ema_price",
                ],
              }
            : {}),
        }}
        defaultVisibleSeries={[
          "average_mid_80_percent_price",
          ...(showUnidentifiedSeries ? ["unidentified_average_mid_80_percent_price"] : []),
        ]}
        referenceValues={referenceValues}
      />
    </section>
  );
};
