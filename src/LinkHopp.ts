import { Platform, Linking, EmitterSubscription } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getInstallReferrer, getClipboard, REFERRER_TOKEN_PATTERN, CLIPBOARD_PREFIX } from './referrer';
import type {
  LinkHoppLink,
  LinkHoppConfig,
  LinkHoppLinkCallback,
  MatchResponse,
} from './types';

const STORAGE_KEY = 'linkhopp_deferred_checked';
const DEFAULT_BASE_URL = 'https://linkhopp.com';
const REQUEST_TIMEOUT_MS = 10_000;
const DIRECT_DUPLICATE_WINDOW_MS = 2_000;
const LINKHOPP_LINK = /^https:\/\/(?:[a-z0-9-]+\.)?linkhopp\.com\//i;

type LinkPayload = NonNullable<MatchResponse['link']>;

interface DirectLinks {
  pending: Map<string, Promise<LinkHoppLink | null>>;
  recent: Map<string, number>;
  initialUrl?: string;
  startupEventUrl?: string;
}

/**
 * LinkHopp Deep Linking SDK for React Native.
 *
 * Usage:
 * ```ts
 * import { LinkHopp } from 'linkhopp-react-native';
 *
 * LinkHopp.init({ apiKey: 'YOUR_KEY' });
 * const link = await LinkHopp.checkDeferredLink();
 * ```
 */
class LinkHoppSDK {
  private apiKey: string = '';
  private baseUrl: string = DEFAULT_BASE_URL;
  private initialized: boolean = false;
  private deferredCheckInProgress: boolean = false;
  private linkSubscription: EmitterSubscription | null = null;
  private directLinks: DirectLinks = { pending: new Map(), recent: new Map() };

  // --------------------------------------------------------------------------
  // Public API
  // --------------------------------------------------------------------------

  /**
   * Initialize the SDK. Must be called before any other method.
   *
   * @param config.apiKey  The project's app key from the LinkHopp dashboard.
   * @param config.baseUrl Custom worker URL (defaults to https://linkhopp.com).
   */
  init(config: LinkHoppConfig): void {
    if (!config.apiKey || config.apiKey.length === 0) {
      throw new Error('LinkHopp: apiKey must not be empty');
    }

    const baseUrl = config.baseUrl?.replace(/\/+$/, '') || DEFAULT_BASE_URL;
    if (this.apiKey !== config.apiKey || this.baseUrl !== baseUrl) {
      this.directLinks = { pending: new Map(), recent: new Map() };
    }
    this.apiKey = config.apiKey;
    this.baseUrl = baseUrl;
    this.initialized = true;
  }

  /**
   * Check for a deferred deep link (post-install attribution), Android only.
   *
   * Reads the Play Install Referrer token and asks the server for the link.
   * Returns a `LinkHoppLink` on a match, otherwise `null`. No device signals
   * are collected or sent. On iOS this returns `null`; use
   * `redeemClipboardLink()` there, from a user action.
   * Concurrent calls are ignored. Runs at most once per installation (a
   * missing referrer package, network errors and HTTP errors do not count).
   */
  async checkDeferredLink(): Promise<LinkHoppLink | null> {
    this.requireInitialized();
    if (Platform.OS !== 'android') return null;
    if (this.deferredCheckInProgress) return null;
    this.deferredCheckInProgress = true;

    try {
      if ((await AsyncStorage.getItem(STORAGE_KEY)) === 'true') return null;

      const referrer = await this.readInstallReferrer();
      if (referrer === undefined) return null; // no source available: retry later

      const m = referrer ? REFERRER_TOKEN_PATTERN.exec(referrer) : null;
      if (!m) {
        // Referrer read fine but carries no LinkHopp token: nothing to match.
        await AsyncStorage.setItem(STORAGE_KEY, 'true');
        return null;
      }

      return await this.matchToken(m[1]);
    } catch (e) {
      console.warn('LinkHopp: deferred link check failed:', e);
      return null;
    } finally {
      this.deferredCheckInProgress = false;
    }
  }

  /**
   * iOS: redeem a "linkhopp:<token>" value from the clipboard.
   *
   * Call this ONLY from an explicit user action (e.g. a "Continue from link"
   * button). Reading the clipboard makes iOS show a paste prompt, and you need
   * the user's consent (Section 25 TDDDG in Germany). The SDK never reads the
   * clipboard on its own. The clipboard is cleared after a match.
   */
  async redeemClipboardLink(): Promise<LinkHoppLink | null> {
    this.requireInitialized();
    if (Platform.OS !== 'ios') return null;
    if (this.deferredCheckInProgress) return null;
    this.deferredCheckInProgress = true;

    try {
      if ((await AsyncStorage.getItem(STORAGE_KEY)) === 'true') return null;
      const text = await this.readClipboardText();
      if (!text) return null;
      const link = await this.matchToken(text);
      if (link) this.clearClipboardToken();
      return link;
    } catch (e) {
      console.warn('LinkHopp: clipboard redeem failed:', e);
      return null;
    } finally {
      this.deferredCheckInProgress = false;
    }
  }

  /**
   * Register a listener for resolved LinkHopp links while the app is running.
   *
   * Any previously registered listener is automatically removed to prevent
   * memory leaks.
   *
   * @param callback Invoked when a link is successfully resolved.
   */
  handleLink(callback: LinkHoppLinkCallback): void {
    this.requireInitialized();

    // Remove previous listener
    if (this.linkSubscription) {
      this.linkSubscription.remove();
      this.linkSubscription = null;
    }

    const subscribedAt = Date.now();
    let first = true;
    const subscription = Linking.addEventListener('url', ({ url }) => {
      const startupEvent = first && Date.now() - subscribedAt < DIRECT_DUPLICATE_WINDOW_MS;
      first = false;
      void this.resolveForDelivery(
        url,
        startupEvent ? 'startupEvent' : 'event',
        () => this.linkSubscription === subscription,
        async (link) => {
          try {
            await callback(link);
          } catch {
            console.warn('LinkHopp: handleLink callback failed');
          }
        },
      );
    });
    this.linkSubscription = subscription;
  }

  /**
   * Check whether the app was launched via a deep link (cold start).
   *
   * @returns The resolved opening link, or `null` if unavailable or already
   * delivered through the warm-link listener.
   */
  async getInitialLink(): Promise<LinkHoppLink | null> {
    this.requireInitialized();

    const state = this.directLinks;
    try {
      const url = await withTimeout(Linking.getInitialURL(), 5_000);
      if (url && this.directLinks === state) {
        return await this.resolveForDelivery(url, 'initial');
      }
    } catch {
      console.warn('LinkHopp: getInitialLink failed');
    }

    return null;
  }

  /**
   * Resolve a LinkHopp short URL without triggering a listener. Returns
   * `null` if the link cannot be resolved. A later call can retry.
   */
  async resolveLink(url: string): Promise<LinkHoppLink | null> {
    this.requireInitialized();
    if (!LINKHOPP_LINK.test(url)) {
      console.warn('LinkHopp: expected a LinkHopp HTTPS link');
      return null;
    }

    // The OS can report one URL through several entry points while HTTP is pending.
    const { pending } = this.directLinks;
    let request = pending.get(url);
    if (!request) {
      request = this.requestDirectLink(url).finally(() => pending.delete(url));
      pending.set(url, request);
    }
    return request;
  }

  /**
   * Remove all listeners and release resources.
   * Call this in your root component's cleanup / unmount.
   */
  dispose(): void {
    if (this.linkSubscription) {
      this.linkSubscription.remove();
      this.linkSubscription = null;
    }
  }

  /**
   * Reset the deferred-check flag. Useful for testing.
   */
  async resetDeferredCheck(): Promise<void> {
    await AsyncStorage.removeItem(STORAGE_KEY);
  }

  // --------------------------------------------------------------------------
  // Private helpers
  // --------------------------------------------------------------------------

  private requireInitialized(): void {
    if (!this.initialized) {
      throw new Error(
        'LinkHopp.init() must be called before using any other method',
      );
    }
  }

  private async resolveForDelivery(
    url: string,
    source: 'initial' | 'startupEvent' | 'event',
    listenerIsCurrent?: () => boolean,
    onLink?: LinkHoppLinkCallback,
  ): Promise<LinkHoppLink | null> {
    const state = this.directLinks;
    const isDuplicate = () => {
      const recent = Date.now() - (state.recent.get(url) ?? -Infinity) < DIRECT_DUPLICATE_WINDOW_MS;
      if (source === 'initial' && (state.startupEventUrl === url || recent)) {
        state.initialUrl = url;
      }
      return (source !== 'event' && state.initialUrl === url) || recent;
    };

    if (listenerIsCurrent?.() === false || isDuplicate()) return null;
    const link = await this.resolveLink(url);
    if (!link || this.directLinks !== state || listenerIsCurrent?.() === false || isDuplicate()) {
      return null;
    }

    const now = Date.now();
    for (const [deliveredUrl, deliveredAt] of state.recent) {
      if (now - deliveredAt >= DIRECT_DUPLICATE_WINDOW_MS) state.recent.delete(deliveredUrl);
    }
    state.recent.set(url, now);
    if (source === 'initial') state.initialUrl = url;
    if (source === 'startupEvent') state.startupEventUrl = url;
    onLink?.(link);
    return link;
  }

  private async requestDirectLink(url: string): Promise<LinkHoppLink | null> {
    const controller = new AbortController();
    try {
      return await withTimeout((async () => {
        const response = await fetch(`${this.baseUrl}/api/v1/resolve`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-API-Key': this.apiKey },
          body: JSON.stringify({ url }),
          redirect: 'error',
          signal: controller.signal,
        });

        if (response.status !== 200) {
          console.warn(`LinkHopp: resolve request failed with status ${response.status}`);
          return null;
        }

        const result = (await response.json()) as { resolved?: boolean; link?: LinkPayload | null } | null;
        if (result?.resolved === false && result.link === null) {
          console.warn('LinkHopp: direct link was not resolved');
          return null;
        }
        const link = result?.link;
        if (result?.resolved !== true || typeof link?.destination_url !== 'string' ||
            !link.destination_url.trim()) {
          console.warn('LinkHopp: resolve response was invalid');
          return null;
        }
        return this.parseLink(link, 'direct');
      })(), REQUEST_TIMEOUT_MS);
    } catch {
      console.warn('LinkHopp: resolve request failed or timed out');
      return null;
    } finally {
      controller.abort();
    }
  }

  /**
   * Send the match request to the worker endpoint.
   */
  private async postMatch(
    body: Record<string, string>,
  ): Promise<MatchResponse | null> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    try {
      const response = await fetch(`${this.baseUrl}/api/v1/match`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-API-Key': this.apiKey,
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });

      if (response.ok) {
        return (await response.json()) as MatchResponse;
      }

      console.warn(
        `LinkHopp: match request failed with status ${response.status}`,
      );
      return null;
    } catch (e: unknown) {
      if ((e as { name?: string } | null)?.name === 'AbortError') {
        console.warn('LinkHopp: match request timed out');
      } else {
        console.warn('LinkHopp: match request error:', e);
      }
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  /** Send the token to the server. Marks the install as checked on a definite answer. */
  private async matchToken(token: string): Promise<LinkHoppLink | null> {
    const result = await this.postMatch({ token });
    if (result === null) return null; // network/HTTP error: retry next time
    await AsyncStorage.setItem(STORAGE_KEY, 'true');
    return result.matched && result.link ? this.parseLink(result.link, result.method) : null;
  }

  /**
   * Android: read the Play Install Referrer string.
   * Returns undefined if no source could be read (package missing, error).
   */
  private async readInstallReferrer(): Promise<string | null | undefined> {
    try {
      return await withTimeout(getInstallReferrer(), 5_000);
    } catch (e) {
      console.warn('LinkHopp: install referrer error:', e);
      return undefined;
    }
  }

  /**
   * iOS: read "linkhopp:<token>" from the clipboard. The server understands
   * the prefix, so the text is sent unchanged.
   */
  private async readClipboardText(): Promise<string | null> {
    try {
      const text = (await getClipboard().getString())?.trim();
      if (text && text.startsWith(CLIPBOARD_PREFIX) && text.length > CLIPBOARD_PREFIX.length) {
        return text;
      }
    } catch (e) {
      console.warn('LinkHopp: clipboard read error:', e);
    }
    return null;
  }

  /**
   * iOS: clear the clipboard token after a successful match.
   */
  private clearClipboardToken(): void {
    try {
      getClipboard().setString('');
    } catch {
      // Silently ignore — clipboard clearing is best-effort
    }
  }

  /**
   * Parse the link payload shared by install matching and direct resolution.
   */
  private parseLink(link: LinkPayload, method: string | null): LinkHoppLink {
    return {
      destinationUrl: link.destination_url ?? '',
      metadata: link.metadata ?? {},
      campaign: link.campaign ?? null,
      utmSource: link.utm_source ?? null,
      utmMedium: link.utm_medium ?? null,
      utmCampaign: link.utm_campaign ?? null,
      matchMethod: method ?? null,
    };
  }
}

// ---------------------------------------------------------------------------
// Utility
// ---------------------------------------------------------------------------

/**
 * Race a promise against a timeout. Rejects with an error if the timeout fires first.
 */
function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Timeout')), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

// ---------------------------------------------------------------------------
// Singleton export
// ---------------------------------------------------------------------------

/**
 * Global LinkHopp instance. Use this directly:
 *
 * ```ts
 * import { LinkHopp } from 'linkhopp-react-native';
 * LinkHopp.init({ apiKey: '...' });
 * ```
 */
export const LinkHopp = new LinkHoppSDK();
