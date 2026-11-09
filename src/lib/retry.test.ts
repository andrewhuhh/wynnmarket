import { afterEach, describe, expect, it, vi } from "vitest";

import { withRetry } from "./retry";

function transientError(message: string) {
  return Object.assign(new Error(message), { status: 503 });
}

describe("withRetry", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("returns the successful result without retrying", async () => {
    const fn = vi.fn().mockResolvedValue("ok");

    await expect(withRetry(fn)).resolves.toBe("ok");
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("retries transient failures with exponential delays", async () => {
    vi.useFakeTimers();
    const fn = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(transientError("first"))
      .mockRejectedValueOnce(transientError("second"))
      .mockResolvedValue("ok");

    const result = withRetry(fn, { maxRetries: 2, baseDelayMs: 10, jitter: false });
    await vi.advanceTimersByTimeAsync(10);
    await vi.advanceTimersByTimeAsync(20);

    await expect(result).resolves.toBe("ok");
    expect(fn).toHaveBeenCalledTimes(3);
  });

  it("throws the last error after retries are exhausted", async () => {
    vi.useFakeTimers();
    const first = transientError("first");
    const last = transientError("last");
    const fn = vi.fn<() => Promise<string>>().mockRejectedValueOnce(first).mockRejectedValueOnce(last);

    const result = withRetry(fn, { maxRetries: 1, baseDelayMs: 10, jitter: false });
    const rejection = expect(result).rejects.toBe(last);
    await vi.advanceTimersByTimeAsync(10);

    await rejection;
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it("does not retry non-transient errors", async () => {
    const error = new Error("validation failed");
    const fn = vi.fn<() => Promise<string>>().mockRejectedValue(error);

    await expect(withRetry(fn, { maxRetries: 2, baseDelayMs: 1 })).rejects.toBe(error);
    expect(fn).toHaveBeenCalledTimes(1);
  });
});
