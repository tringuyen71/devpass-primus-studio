/** Browser API client. Adds the CSRF header and normalises the error envelope. */
export class ApiError extends Error {
  readonly code: string;
  readonly status: number;
  readonly missingEnv: string[];
  constructor(status: number, code: string, message: string, missingEnv: string[] = []) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.missingEnv = missingEnv;
  }
}

export async function api<T>(path: string, init: { method?: "GET" | "POST"; body?: unknown } = {}): Promise<T> {
  const method = init.method ?? "GET";
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      headers: method === "POST" ? { "Content-Type": "application/json", "x-devpass-csrf": "1" } : undefined,
      body: method === "POST" ? JSON.stringify(init.body ?? {}) : undefined,
      cache: "no-store",
    });
  } catch {
    throw new ApiError(0, "network_error", "Could not reach the DevPass server.");
  }
  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (!res.ok) {
    const err = (data as { error?: { code?: string; message?: string; missingEnv?: string[] } } | null)?.error;
    throw new ApiError(res.status, err?.code ?? "http_error", err?.message ?? `Request failed (${res.status}).`, err?.missingEnv ?? []);
  }
  return data as T;
}
