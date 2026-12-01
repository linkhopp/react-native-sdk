import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

type UrlListener = (event: { url: string }) => void;

const { store, rn } = vi.hoisted(() => ({ store: {} as Record<string, string>, rn: {
  Platform: { OS: 'android', Version: 34 },
  Linking: {
    addEventListener: vi.fn((_event: string, _listener: UrlListener) => ({ remove: () => {} })),
    getInitialURL: vi.fn<() => Promise<string | null>>(),
  },
  NativeModules: {} as Record<string, unknown>,
  Dimensions: { get: () => ({ width: 400, height: 800 }) },
  PixelRatio: { get: () => 2 },
} }));
vi.mock('react-native', () => rn);
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: async (k: string) => store[k] ?? null,
    setItem: async (k: string, v: string) => { store[k] = v; },
    removeItem: async (k: string) => { delete store[k]; },
  },
}));

import { LinkHopp } from '../src/LinkHopp';
import { loader } from '../src/referrer';

const LINK = {
  destination_url: 'myapp://p/1', metadata: {}, campaign: 'c',
  utm_source: null, utm_medium: null, utm_campaign: null,
};
let clip = '';
const clipboardMod = { getString: async () => clip, setString: (s: string) => { clip = s; } };
let modules: Record<string, unknown> = {};
const fetchMock = vi.fn();

function ok(body: unknown) { return { ok: true, status: 200, json: async () => body }; }
const sent = () => JSON.parse(fetchMock.mock.calls[0][1].body);

beforeEach(async () => {
  for (const k of Object.keys(store)) delete store[k];
  rn.Platform.OS = 'android';
  clip = '';
  modules = {};
  loader.load = (n: string) => { if (n in modules) return modules[n]; throw new Error(`Cannot find module '${n}'`); };
  fetchMock.mockReset();
  rn.Linking.getInitialURL.mockReset().mockResolvedValue(null);
  rn.Linking.addEventListener.mockClear();
  vi.stubGlobal('fetch', fetchMock);
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  LinkHopp.init({ apiKey: 'k_test' });
});

afterEach(() => {
  LinkHopp.dispose();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('checkDeferredLink Android', () => {
  it('sends referrer token from expo-application and returns the link', async () => {
    modules['expo-application'] = { getInstallReferrerAsync: async () => 'utm_x=1&linkhopp_token=abcDEF1234' };
    fetchMock.mockResolvedValue(ok({ matched: true, method: 'referrer', link: LINK }));
    const r = await LinkHopp.checkDeferredLink();
    expect(r?.destinationUrl).toBe('myapp://p/1');
    expect(r?.matchMethod).toBe('referrer');
    expect(sent().token).toBe('abcDEF1234');
    expect(fetchMock.mock.calls[0][0]).toBe('https://linkhopp.com/api/v1/match');
    expect(fetchMock.mock.calls[0][1].headers['X-API-Key']).toBe('k_test');
  });

  it('works with react-native-play-install-referrer', async () => {
    modules['react-native-play-install-referrer'] = {
      PlayInstallReferrer: { getInstallReferrerInfo: (cb: any) => cb({ installReferrer: 'linkhopp_token=zzzzzzzz99' }, null) },
    };
    fetchMock.mockResolvedValue(ok({ matched: true, method: 'referrer', link: LINK }));
    await LinkHopp.checkDeferredLink();
    expect(sent().token).toBe('zzzzzzzz99');
  });

  it('without referrer package: warns clearly, sends nothing, retries later', async () => {
    const r = await LinkHopp.checkDeferredLink();
    expect(r).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(store['linkhopp_deferred_checked']).toBeUndefined();
    expect((console.warn as any).mock.calls.flat().join(' ')).toContain('expo install expo-application');
  });

  it('sends only the token, no device signals', async () => {
    modules['expo-application'] = { getInstallReferrerAsync: async () => 'linkhopp_token=abcDEF1234' };
    fetchMock.mockResolvedValue(ok({ matched: false, method: null, link: null }));
    await LinkHopp.checkDeferredLink();
    expect(sent()).toEqual({ token: 'abcDEF1234' });
  });

  it('ignores a referrer without our token', async () => {
    modules['expo-application'] = { getInstallReferrerAsync: async () => 'utm_source=google-play' };
    expect(await LinkHopp.checkDeferredLink()).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(store['linkhopp_deferred_checked']).toBe('true');
  });
});

describe('checkDeferredLink common behaviour', () => {
  beforeEach(() => { modules['expo-application'] = { getInstallReferrerAsync: async () => 'linkhopp_token=abcDEF1234' }; });

  it('runs only once per install after a definite answer', async () => {
    fetchMock.mockResolvedValue(ok({ matched: false, method: null, link: null }));
    await LinkHopp.checkDeferredLink();
    await LinkHopp.checkDeferredLink();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('does not mark as checked on network error (retry next launch)', async () => {
    fetchMock.mockRejectedValueOnce(new Error('offline'));
    expect(await LinkHopp.checkDeferredLink()).toBeNull();
    fetchMock.mockResolvedValue(ok({ matched: true, method: 'referrer', link: LINK }));
    expect((await LinkHopp.checkDeferredLink())?.campaign).toBe('c');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('does not mark as checked on HTTP 500', async () => {
    fetchMock.mockResolvedValueOnce({ ok: false, status: 500, json: async () => ({}) });
    expect(await LinkHopp.checkDeferredLink()).toBeNull();
    expect(store['linkhopp_deferred_checked']).toBeUndefined();
  });

  it('maps null link fields', async () => {
    fetchMock.mockResolvedValue(ok({ matched: true, method: 'referrer', link: { ...LINK, campaign: null, metadata: undefined } }));
    const r = await LinkHopp.checkDeferredLink();
    expect(r).toMatchObject({ campaign: null, metadata: {}, matchMethod: 'referrer' });
  });

  it('throws when init was not called with an apiKey', () => {
    expect(() => LinkHopp.init({ apiKey: '' })).toThrow();
  });
});

describe('iOS', () => {
  beforeEach(() => {
    rn.Platform.OS = 'ios'; rn.Platform.Version = '17.0' as any;
    modules['@react-native-clipboard/clipboard'] = { default: clipboardMod };
  });

  it('checkDeferredLink never reads the clipboard and sends nothing', async () => {
    clip = 'linkhopp:tok12345678';
    expect(await LinkHopp.checkDeferredLink()).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(clip).toBe('linkhopp:tok12345678');
  });

  it('redeemClipboardLink sends the prefixed token only and clears the clipboard on match', async () => {
    clip = 'linkhopp:tok12345678';
    fetchMock.mockResolvedValue(ok({ matched: true, method: 'clipboard', link: LINK }));
    const r = await LinkHopp.redeemClipboardLink();
    expect(r?.destinationUrl).toBe('myapp://p/1');
    expect(sent()).toEqual({ token: 'linkhopp:tok12345678' });
    expect(clip).toBe('');
  });

  it('redeemClipboardLink ignores foreign clipboard text', async () => {
    clip = 'hello world';
    expect(await LinkHopp.redeemClipboardLink()).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(clip).toBe('hello world');
  });

  describe('the clipboard is cleared only after a confirmed match', () => {
    const TOKEN = 'linkhopp:tok12345678';
    beforeEach(() => { clip = TOKEN; });

    it('keeps the clipboard when the server does not know the token (noMatch)', async () => {
      fetchMock.mockResolvedValue(ok({ matched: false, method: null, link: null }));
      expect(await LinkHopp.redeemClipboardLink()).toBeNull();
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(clip).toBe(TOKEN);
    });

    it('keeps the clipboard when matched is true but the link is missing', async () => {
      fetchMock.mockResolvedValue(ok({ matched: true, method: 'clipboard', link: null }));
      expect(await LinkHopp.redeemClipboardLink()).toBeNull();
      expect(clip).toBe(TOKEN);
    });

    it('keeps the clipboard on an HTTP error and allows a retry', async () => {
      fetchMock.mockResolvedValueOnce({ ok: false, status: 500, json: async () => ({}) });
      expect(await LinkHopp.redeemClipboardLink()).toBeNull();
      expect(clip).toBe(TOKEN);
      expect(store['linkhopp_deferred_checked']).toBeUndefined();

      fetchMock.mockResolvedValueOnce(ok({ matched: true, method: 'clipboard', link: LINK }));
      expect((await LinkHopp.redeemClipboardLink())?.destinationUrl).toBe('myapp://p/1');
      expect(clip).toBe('');
    });

    it('keeps the clipboard on a network error', async () => {
      fetchMock.mockRejectedValue(new Error('offline'));
      expect(await LinkHopp.redeemClipboardLink()).toBeNull();
      expect(clip).toBe(TOKEN);
    });
  });
});

describe('Android does not touch the clipboard method', () => {
  it('redeemClipboardLink returns null on Android', async () => {
    expect(await LinkHopp.redeemClipboardLink()).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('direct links', () => {
  const inviteA = 'https://team.linkhopp.com/invite-a?utm_source=mail#original';
  const inviteB = 'https://team.linkhopp.com/invite-b';
  const appKey = 'fixture-app-key';
  const managementKey = 'fixture-management-key';

  const payload = (invite: string) => ({
    ...LINK,
    destination_url: `myapp://invitation/${invite}?view=details`,
    metadata: { invite, role: 'guest', nested: { area: 'Süd' } },
    utm_source: 'mail',
    utm_medium: 'newsletter',
    utm_campaign: 'welcome',
  });
  const resolved = (invite: string) => ok({ resolved: true, link: payload(invite) });
  const emit = (url: string) => {
    const calls = rn.Linking.addEventListener.mock.calls;
    calls[calls.length - 1][1]({ url });
  };

  beforeEach(() => {
    LinkHopp.init({ apiKey: appKey, baseUrl: 'https://resolver.example.test/' });
  });

  it('resolves two different invitations with their own destination and metadata', async () => {
    rn.Linking.getInitialURL.mockResolvedValue(inviteA);
    fetchMock.mockResolvedValueOnce(resolved('a')).mockResolvedValueOnce(resolved('b'));

    expect(await LinkHopp.getInitialLink()).toEqual({
      destinationUrl: 'myapp://invitation/a?view=details',
      metadata: { invite: 'a', role: 'guest', nested: { area: 'Süd' } },
      campaign: 'c',
      utmSource: 'mail',
      utmMedium: 'newsletter',
      utmCampaign: 'welcome',
      matchMethod: 'direct',
    });

    const handler = vi.fn();
    LinkHopp.handleLink(handler);
    emit(inviteB);
    await vi.waitFor(() => expect(handler).toHaveBeenCalledTimes(1));
    expect(handler).toHaveBeenCalledWith(expect.objectContaining({
      destinationUrl: 'myapp://invitation/b?view=details',
      metadata: { invite: 'b', role: 'guest', nested: { area: 'Süd' } },
      matchMethod: 'direct',
    }));
    for (const [index, url] of [inviteA, inviteB].entries()) {
      const [endpoint, request] = fetchMock.mock.calls[index];
      expect(endpoint).toBe('https://resolver.example.test/api/v1/resolve');
      expect(request.method).toBe('POST');
      expect(request.headers).toEqual({ 'Content-Type': 'application/json', 'X-API-Key': appKey });
      expect(JSON.parse(request.body)).toEqual({ url });
    }
    expect(store['linkhopp_deferred_checked']).toBeUndefined();
  });

  it.each(['initial', 'listener'] as const)(
    'coalesces concurrent start and repeat events when %s starts resolving first',
    async (first) => {
      vi.useFakeTimers();
      let respond!: (response: unknown) => void;
      fetchMock.mockImplementation(() => new Promise((resolve) => { respond = resolve; }));
      rn.Linking.getInitialURL.mockResolvedValue(inviteA);
      const handler = vi.fn();
      LinkHopp.handleLink(handler);

      if (first === 'listener') emit(inviteA);
      const initial = LinkHopp.getInitialLink();
      await vi.advanceTimersByTimeAsync(0);
      emit(inviteA);
      emit(inviteA);
      await vi.advanceTimersByTimeAsync(2_100);
      expect(fetchMock).toHaveBeenCalledTimes(1);

      respond(resolved('a'));
      await vi.advanceTimersByTimeAsync(0);
      const link = await initial;
      expect(Number(link !== null) + handler.mock.calls.length).toBe(1);
      emit(inviteA);
      await vi.advanceTimersByTimeAsync(0);
      expect(Number(link !== null) + handler.mock.calls.length).toBe(1);
      expect(await LinkHopp.getInitialLink()).toBeNull();
      expect(fetchMock).toHaveBeenCalledTimes(1);

      // A later user tap on the same short link is a new warm event.
      await vi.advanceTimersByTimeAsync(2_100);
      emit(inviteA);
      respond(resolved('a'));
      await vi.advanceTimersByTimeAsync(0);
      expect(Number(link !== null) + handler.mock.calls.length).toBe(2);
      expect(fetchMock).toHaveBeenCalledTimes(2);
    },
  );

  it('can resolve again after a failed startup, with no synthetic destination', async () => {
    rn.Linking.getInitialURL.mockResolvedValue(inviteA);
    fetchMock
      .mockResolvedValueOnce(ok({ resolved: false, link: null }))
      .mockResolvedValueOnce(resolved('a'));

    const handler = vi.fn();
    LinkHopp.handleLink(handler);
    emit(inviteA);
    expect(await LinkHopp.getInitialLink()).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(handler).not.toHaveBeenCalled();

    emit(inviteA);
    await vi.waitFor(() => expect(handler).toHaveBeenCalledTimes(1));
    expect(await LinkHopp.getInitialLink()).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it.each([400, 401, 403, 429, 503])('handles HTTP %i without logging server data or keys', async (status) => {
    fetchMock.mockResolvedValue({
      status,
      json: async () => ({ message: `${managementKey} ${appKey} ${inviteA}` }),
    });
    expect(await LinkHopp.resolveLink(inviteA)).toBeNull();
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining(String(status)));
    const warnings = vi.mocked(console.warn).mock.calls.flat().join(' ');
    for (const value of [managementKey, appKey, inviteA]) {
      expect(warnings).not.toContain(value);
    }
  });

  it('returns null when offline and manual retries do not invoke listeners', async () => {
    fetchMock
      .mockRejectedValueOnce(new Error(`${managementKey} ${appKey} ${inviteA}`))
      .mockResolvedValueOnce(resolved('a'));
    const handler = vi.fn();
    LinkHopp.handleLink(handler);

    expect(await LinkHopp.resolveLink(inviteA)).toBeNull();
    expect(console.warn).toHaveBeenCalledWith('LinkHopp: resolve request failed or timed out');
    expect((await LinkHopp.resolveLink(inviteA))?.matchMethod).toBe('direct');
    expect(handler).not.toHaveBeenCalled();
  });

  it('does not send unrelated native links and rejects a missing destination', async () => {
    expect(await LinkHopp.resolveLink('https://account.example.test/oauth?code=private')).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
    fetchMock.mockResolvedValue(ok({ resolved: true, link: { ...LINK, destination_url: '' } }));
    expect(await LinkHopp.resolveLink(inviteA)).toBeNull();
  });

  it('does not call a disposed listener after its request completes', async () => {
    let respond!: (response: unknown) => void;
    fetchMock.mockImplementation(() => new Promise((resolve) => { respond = resolve; }));
    const handler = vi.fn();
    LinkHopp.handleLink(handler);
    emit(inviteA);
    LinkHopp.dispose();
    respond(resolved('a'));

    rn.Linking.getInitialURL.mockResolvedValue(inviteA);
    expect((await LinkHopp.getInitialLink())?.matchMethod).toBe('direct');
    expect(handler).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
