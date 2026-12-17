const DEFAULT_ORIGINS = [
  'https://apex-evolve.pages.dev',
  'http://localhost:5173', 'http://127.0.0.1:5173',
  'http://localhost:4173', 'http://127.0.0.1:4173',
];

export function allowedOrigin(origin: string | null | undefined, configured?: string): boolean {
  // Non-browser tooling has no Origin. Browser origins must match the explicit list.
  if (!origin) return true;
  return (configured ? configured.split(',').map((value) => value.trim()) : DEFAULT_ORIGINS).includes(origin);
}

export function corsHeaders(origin: string | null | undefined, configured?: string): Record<string, string> {
  return {
    ...(origin && allowedOrigin(origin, configured) ? { 'Access-Control-Allow-Origin': origin } : {}),
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Cache-Control': 'no-store',
    Vary: 'Origin',
  };
}

/** Small bounded per-process abuse guard; production also needs edge/WAF limits. */
export class AttemptLimiter {
  private readonly attempts = new Map<string, { start: number; count: number }>();
  constructor(private readonly limit: number, private readonly windowMs: number) {}
  allow(key: string, now = Date.now()) {
    for (const [entryKey, entry] of this.attempts) if (now - entry.start >= this.windowMs) this.attempts.delete(entryKey);
    let entry = this.attempts.get(key);
    if (!entry) {
      if (this.attempts.size >= 10_000) return false;
      entry = { start: now, count: 0 };
      this.attempts.set(key, entry);
    }
    return ++entry.count <= this.limit;
  }
}
