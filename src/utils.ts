/**
 * Utility function to retry an asynchronous function with exponential backoff.
 */
export async function retry<T>(
  fn: () => Promise<T>,
  retries: number = 3,
  delayMs: number = 1500,
  onRetry?: (error: any, attempt: number) => void
): Promise<T> {
  for (let i = 0; i < retries; i++) {
    try {
      return await fn();
    } catch (err: any) {
      if (i === retries - 1) {
        throw err;
      }
      if (onRetry) {
        onRetry(err, i + 1);
      }
      const backoffDelay = delayMs * Math.pow(2, i);
      await new Promise((resolve) => setTimeout(resolve, backoffDelay));
    }
  }
  throw new Error("Retry logic error");
}

/**
 * Standard sleep/delay helper
 */
export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Verify required environment variables are set.
 */
export function checkEnv(): void {
  const missing: string[] = [];
  if (!process.env.GROQ_API_KEY) missing.push("GROQ_API_KEY");
  if (!process.env.HF_API_KEY) missing.push("HF_API_KEY");

  if (missing.length > 0) {
    throw new Error(`Missing environment variables: ${missing.join(", ")}. Please define them in a .env file.`);
  }
}
