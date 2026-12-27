import {
  ApiClient,
  ApiError,
  type FetchLike,
  type TokenPair,
} from '@/services/api/ApiClient';

function jsonResponse(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as unknown as Response;
}

function authHeader(init?: RequestInit): string | undefined {
  return (init?.headers as Record<string, string> | undefined)?.Authorization;
}

describe('ApiClient', () => {
  it('refreshes once on token_expired and retries with the new access token', async () => {
    const calls: Array<{ url: string; auth?: string }> = [];
    let overviewAttempts = 0;
    const fetchImpl: FetchLike = async (url, init) => {
      calls.push({ url, auth: authHeader(init) });
      if (url.endsWith('/api/v1/auth/refresh')) {
        return jsonResponse(200, {
          data: {
            tokens: { access_token: 'new-access', refresh_token: 'new-refresh' },
          },
        });
      }
      overviewAttempts += 1;
      if (overviewAttempts === 1) {
        return jsonResponse(401, {
          error: { code: 'token_expired', message: 'expired' },
        });
      }
      return jsonResponse(200, { data: { ok: true } });
    };
    const changes: Array<TokenPair | null> = [];
    const client = new ApiClient({
      baseUrl: 'http://test',
      fetchImpl,
      onTokensChanged: (tokens) => changes.push(tokens),
    });
    client.setTokens(
      { accessToken: 'old-access', refreshToken: 'old-refresh' },
      false,
    );

    await expect(client.request('GET', '/api/v1/overview')).resolves.toEqual({
      ok: true,
    });

    expect(overviewAttempts).toBe(2);
    expect(calls.map((call) => call.url)).toEqual([
      'http://test/api/v1/overview',
      'http://test/api/v1/auth/refresh',
      'http://test/api/v1/overview',
    ]);
    expect(calls[2].auth).toBe('Bearer new-access');
    expect(client.getTokens()).toEqual({
      accessToken: 'new-access',
      refreshToken: 'new-refresh',
    });
    expect(changes).toEqual([
      { accessToken: 'new-access', refreshToken: 'new-refresh' },
    ]);
  });

  it('shares a single refresh between concurrent expired requests', async () => {
    let refreshCount = 0;
    const fetchImpl: FetchLike = async (url, init) => {
      if (url.endsWith('/api/v1/auth/refresh')) {
        refreshCount += 1;
        return jsonResponse(200, {
          data: {
            tokens: { access_token: 'fresh', refresh_token: 'fresh-refresh' },
          },
        });
      }
      if (authHeader(init) === 'Bearer expired') {
        return jsonResponse(401, {
          error: { code: 'token_expired', message: 'expired' },
        });
      }
      return jsonResponse(200, { data: { url } });
    };
    const client = new ApiClient({ baseUrl: 'http://test', fetchImpl });
    client.setTokens(
      { accessToken: 'expired', refreshToken: 'refresh' },
      false,
    );

    const results = await Promise.all([
      client.request<{ url: string }>('GET', '/api/v1/overview'),
      client.request<{ url: string }>('GET', '/api/v1/alerts'),
    ]);

    expect(refreshCount).toBe(1);
    expect(results.map((item) => item.url)).toEqual([
      'http://test/api/v1/overview',
      'http://test/api/v1/alerts',
    ]);
  });

  it('fails protected calls without tokens before touching the network', async () => {
    const fetchImpl = jest.fn();
    const client = new ApiClient({
      baseUrl: 'http://test',
      fetchImpl: fetchImpl as FetchLike,
    });

    await expect(client.request('GET', '/api/v1/overview')).rejects.toMatchObject({
      code: 'unauthenticated',
      status: 401,
    });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('maps transport failures to a network_error', async () => {
    const fetchImpl: FetchLike = async () => {
      throw new TypeError('Network request failed');
    };
    const client = new ApiClient({ baseUrl: 'http://test', fetchImpl });

    const failure = await client
      .request('POST', '/api/v1/auth/login', { body: {}, auth: false })
      .catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(ApiError);
    expect((failure as ApiError).code).toBe('network_error');
    expect((failure as ApiError).isNetwork).toBe(true);
  });

  it('surfaces wire validation errors with their field details', async () => {
    const fetchImpl: FetchLike = async () =>
      jsonResponse(422, {
        error: {
          code: 'validation_failed',
          message: 'Validation failed',
          details: { fields: { phone: 'invalid_phone' } },
        },
      });
    const client = new ApiClient({ baseUrl: 'http://test', fetchImpl });

    const failure = await client
      .request('POST', '/api/v1/auth/register', { body: {}, auth: false })
      .catch((error: unknown) => error);

    expect(failure).toMatchObject({
      code: 'validation_failed',
      status: 422,
      details: { fields: { phone: 'invalid_phone' } },
    });
  });
});
