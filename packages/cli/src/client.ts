import { loadAppConfig, saveAppConfig } from "@askwithai/cli-kit";

export interface StoredPullUpConfig extends Record<string, unknown> {
  url?: string;
  apiKey?: string;
}

export interface PullUpConnection {
  url: string;
  apiKey: string | null;
  source: "env" | "config" | "default";
}

/** Resolve PullUp server URL and scoped API key from environment variables or `~/.config/pullup/config.json`. */
export function resolveConnection(
  env: Record<string, string | undefined>,
  overrideUrl?: string,
): PullUpConnection {
  const stored = loadAppConfig<StoredPullUpConfig>("pullup", env);
  const url = (overrideUrl?.trim() || env.PULLUP_URL?.trim() || stored.url?.trim() || "http://localhost:3500").replace(
    /\/+$/,
    "",
  );
  const envKey = env.PULLUP_API_KEY?.trim() || null;
  const storedKey = stored.apiKey?.trim() || null;
  const apiKey = envKey || storedKey;
  const source: PullUpConnection["source"] = envKey ? "env" : storedKey ? "config" : "default";
  return { url, apiKey, source };
}

export function saveConnection(
  config: StoredPullUpConfig,
  env: Record<string, string | undefined>,
): string {
  const existing = loadAppConfig<StoredPullUpConfig>("pullup", env);
  return saveAppConfig(
    "pullup",
    {
      ...existing,
      ...config,
    },
    env,
  );
}

export async function pullupFetch<T>(
  conn: PullUpConnection,
  path: string,
  options: { method?: "GET" | "POST" | "PATCH"; body?: unknown; authHeader?: string; timeoutMs?: number } = {},
): Promise<{ ok: boolean; status: number; data: T | null; error: string | null }> {
  const headers: Record<string, string> = { accept: "application/json" };
  if (options.authHeader) {
    headers.authorization = options.authHeader;
  } else if (conn.apiKey) {
    headers.authorization = `Bearer ${conn.apiKey}`;
  }
  if (options.body !== undefined) {
    headers["content-type"] = "application/json";
  }

  try {
    const res = await fetch(`${conn.url}${path}`, {
      method: options.method ?? "GET",
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: AbortSignal.timeout(options.timeoutMs ?? 8000),
    });
    const text = await res.text();
    let parsed: unknown = null;
    try {
      parsed = text ? (JSON.parse(text) as unknown) : null;
    } catch {
      parsed = null;
    }
    if (!res.ok) {
      const errMsg =
        parsed && typeof parsed === "object" && "error" in parsed && typeof (parsed as { error?: unknown }).error === "string"
          ? (parsed as { error: string }).error
          : `HTTP ${res.status} from ${conn.url}${path}`;
      return { ok: false, status: res.status, data: null, error: errMsg };
    }
    return { ok: true, status: res.status, data: parsed as T, error: null };
  } catch (error) {
    return {
      ok: false,
      status: 0,
      data: null,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}
