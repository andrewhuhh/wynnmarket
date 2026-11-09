export interface RetryOptions {
  /** Max number of retries (default: 2) */
  maxRetries?: number;
  /** Base delay in ms before first retry (default: 150) */
  baseDelayMs?: number;
  /** Whether to apply jitter to delay (default: true) */
  jitter?: boolean;
}

const DEFAULT_OPTIONS: Required<RetryOptions> = {
  maxRetries: 2,
  baseDelayMs: 150,
  jitter: true,
};

function isTransientError(error: unknown): boolean {
  if (error instanceof TypeError) return true;
  if (!error || typeof error !== "object") return false;

  const candidate = error as {
    status?: number;
    code?: string;
    message?: string;
    details?: string;
  };
  if (typeof candidate.status === "number") {
    return candidate.status === 408 || candidate.status === 409 || candidate.status === 425 || candidate.status === 429 || candidate.status >= 500;
  }
  if (candidate.code) {
    if (/^(08|53|54|57P|58)/.test(candidate.code)) return true;
    if (["PGRST000", "PGRST001", "PGRST002", "PGRST003"].includes(candidate.code)) return true;
  }
  const text = `${candidate.message ?? ""} ${candidate.details ?? ""}`.toLowerCase();
  return /network|timeout|timed out|connection|econnreset|econnrefused|etimedout|fetch failed|temporar/.test(text);
}

/**
 * Retry an async operation with exponential backoff.
 * Delays: ~150ms, ~300ms (with jitter).
 */
export async function withRetry<T>(
  fn: () => Promise<T>,
  options?: RetryOptions
): Promise<T> {
  const { maxRetries, baseDelayMs, jitter } = { ...DEFAULT_OPTIONS, ...options };

  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      // react-doctor-disable-next-line react-doctor/async-await-in-loop -- Retry attempts must run sequentially so backoff only happens after a failure.
      return await fn();
    } catch (err) {
      lastError = err;
      if (attempt < maxRetries && isTransientError(err)) {
        const delay = baseDelayMs * 2 ** attempt;
        const finalDelay = jitter ? delay * (0.5 + Math.random() * 0.5) : delay;
        // react-doctor-disable-next-line react-doctor/async-await-in-loop -- Backoff delay is intentionally between retry attempts.
        await new Promise((resolve) => setTimeout(resolve, finalDelay));
      } else {
        break;
      }
    }
  }

  throw lastError;
}
