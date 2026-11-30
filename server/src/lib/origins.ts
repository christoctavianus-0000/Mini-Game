const DEFAULT_ALLOWED_ORIGINS = [
  'https://christoctavianus-0000.github.io',
  'https://localhost',
  'capacitor://localhost',
  'http://localhost:4173',
  'http://127.0.0.1:4173',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:3001',
  'http://127.0.0.1:3001',
];

export function getAllowedOrigins(): string[] {
  const envOrigins = (process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);

  const authOrigins = [
    process.env.BETTER_AUTH_URL,
    process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : undefined,
  ].filter((v): v is string => Boolean(v && v.trim()));

  const normalized = new Set<string>();
  for (const raw of [...DEFAULT_ALLOWED_ORIGINS, ...envOrigins, ...authOrigins]) {
    try {
      normalized.add(new URL(raw).origin);
    } catch {
      // Ignore malformed origin entries
    }
  }
  return [...normalized];
}

export function isAllowedOrigin(origin: string | undefined | null): boolean {
  if (!origin) return false;
  try {
    const normalized = new URL(origin).origin;
    return getAllowedOrigins().includes(normalized);
  } catch {
    return false;
  }
}

export function isAllowedRedirectUrl(targetUrl: string | undefined | null): boolean {
  if (!targetUrl) return false;
  try {
    const parsed = new URL(targetUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return false;
    }
    return isAllowedOrigin(parsed.origin);
  } catch {
    return false;
  }
}
