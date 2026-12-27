import { REQUEST_TIMEOUT_MS } from '@/config';

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
}

export class ApiError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status: number,
    readonly details?: { fields?: Record<string, string> } & Record<
      string,
      unknown
    >,
  ) {
    super(message);
    this.name = 'ApiError';
  }

  get isNetwork(): boolean {
    return this.code === 'network_error';
  }
}

export type FetchLike = (
  input: string,
  init?: RequestInit,
) => Promise<Response>;

type Method = 'GET' | 'POST' | 'DELETE' | 'PUT';

export interface RequestOptions {
  body?: unknown;
  query?: Record<string, string | number | undefined>;
  auth?: boolean;
}

interface ApiClientOptions {
  baseUrl: string;
  fetchImpl?: FetchLike;
  onTokensChanged?: (tokens: TokenPair | null) => void;
}

interface WireTokens {
  access_token: string;
  refresh_token: string;
}

const AUTH_FAILURES = new Set(['token_expired', 'unauthenticated']);

export class ApiClient {
  private tokens: TokenPair | null = null;
  private refreshing: Promise<boolean> | null = null;
  private readonly fetchImpl: FetchLike;

  constructor(private readonly options: ApiClientOptions) {
    this.fetchImpl = options.fetchImpl ?? ((input, init) => fetch(input, init));
  }

  setTokens(tokens: TokenPair | null, notify = true): void {
    this.tokens = tokens;
    if (notify) {
      this.options.onTokensChanged?.(tokens);
    }
  }

  getTokens(): TokenPair | null {
    return this.tokens;
  }

  adoptWireTokens(wire: WireTokens): TokenPair {
    const tokens = {
      accessToken: wire.access_token,
      refreshToken: wire.refresh_token,
    };
    this.setTokens(tokens);
    return tokens;
  }

  async request<T>(
    method: Method,
    path: string,
    options: RequestOptions = {},
  ): Promise<T> {
    const auth = options.auth ?? true;
    try {
      return await this.send<T>(method, path, options, auth);
    } catch (error) {
      if (
        auth &&
        error instanceof ApiError &&
        error.status === 401 &&
        AUTH_FAILURES.has(error.code) &&
        this.tokens &&
        (await this.refreshOnce())
      ) {
        return this.send<T>(method, path, options, auth);
      }
      throw error;
    }
  }

  // Concurrent 401s share one refresh; the server rotates refresh tokens on every use.
  private refreshOnce(): Promise<boolean> {
    if (!this.refreshing) {
      this.refreshing = this.performRefresh().finally(() => {
        this.refreshing = null;
      });
    }
    return this.refreshing;
  }

  private async performRefresh(): Promise<boolean> {
    const refreshToken = this.tokens?.refreshToken;
    if (!refreshToken) {
      return false;
    }
    try {
      const data = await this.send<{ tokens: WireTokens }>(
        'POST',
        '/api/v1/auth/refresh',
        { body: { refresh_token: refreshToken } },
        false,
      );
      this.adoptWireTokens(data.tokens);
      return true;
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        this.setTokens(null);
      }
      return false;
    }
  }

  private async send<T>(
    method: Method,
    path: string,
    options: RequestOptions,
    auth: boolean,
  ): Promise<T> {
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (options.body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }
    if (auth) {
      if (!this.tokens) {
        throw new ApiError('unauthenticated', 'Sign in required', 401);
      }
      headers.Authorization = `Bearer ${this.tokens.accessToken}`;
    }

    const url = this.buildUrl(path, options.query);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    let response: Response;
    try {
      // URL only; headers and bodies are never logged.
      console.log(`[api] ${method} ${url}`);
      response = await this.fetchImpl(url, {
        method,
        headers,
        body:
          options.body !== undefined ? JSON.stringify(options.body) : undefined,
        signal: controller.signal,
      });
    } catch (error) {
      const reason =
        error instanceof Error ? `${error.name}: ${error.message}` : String(error);
      console.warn(
        `[api] ${method} ${url} failed${controller.signal.aborted ? ' (timeout)' : ''}: ${reason}`,
      );
      throw new ApiError('network_error', 'Network request failed', 0);
    } finally {
      clearTimeout(timer);
    }

    let payload: unknown = null;
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }

    if (!response.ok) {
      const wire =
        payload && typeof payload === 'object' && 'error' in payload
          ? (payload as {
              error: { code?: string; message?: string; details?: never };
            }).error
          : null;
      throw new ApiError(
        wire?.code ?? 'http_error',
        wire?.message ?? `Request failed with status ${response.status}`,
        response.status,
        wire?.details,
      );
    }

    if (!payload || typeof payload !== 'object' || !('data' in payload)) {
      throw new ApiError('bad_response', 'Unexpected server response', response.status);
    }
    return (payload as { data: T }).data;
  }

  private buildUrl(
    path: string,
    query?: Record<string, string | number | undefined>,
  ): string {
    const params = Object.entries(query ?? {})
      .filter(([, value]) => value !== undefined)
      .map(
        ([key, value]) =>
          `${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`,
      );
    return `${this.options.baseUrl}${path}${params.length ? `?${params.join('&')}` : ''}`;
  }
}
