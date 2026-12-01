/** Mirrors the Ankusa stacks' `dispatch.retry {base_ms: 1000, max_ms: 4000, max_attempts: 6}`. */
export const RETRY = {
  initialInterval: { seconds: 1 },
  maxInterval: { seconds: 4 },
  maxAttempts: 6,
  onMaxAttempts: "pause",
} as const;

/** Mirrors Ankusa's 72 h dedupe TTL. */
export const RETENTION = { days: 3 } as const;
