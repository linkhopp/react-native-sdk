import type { LinkHoppLink, LinkHoppConfig, LinkHoppLinkCallback } from './types';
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
declare class LinkHoppSDK {
    private apiKey;
    private baseUrl;
    private initialized;
    private deferredCheckInProgress;
    private linkSubscription;
    private directLinks;
    /**
     * Initialize the SDK. Must be called before any other method.
     *
     * @param config.apiKey  The project's app key from the LinkHopp dashboard.
     * @param config.baseUrl Custom worker URL (defaults to https://linkhopp.com).
     */
    init(config: LinkHoppConfig): void;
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
    checkDeferredLink(): Promise<LinkHoppLink | null>;
    /**
     * iOS: redeem a "linkhopp:<token>" value from the clipboard.
     *
     * Call this ONLY from an explicit user action (e.g. a "Continue from link"
     * button). Reading the clipboard makes iOS show a paste prompt, and you need
     * the user's consent (Section 25 TDDDG in Germany). The SDK never reads the
     * clipboard on its own. The clipboard is cleared after a match.
     */
    redeemClipboardLink(): Promise<LinkHoppLink | null>;
    /**
     * Register a listener for resolved LinkHopp links while the app is running.
     *
     * Any previously registered listener is automatically removed to prevent
     * memory leaks.
     *
     * @param callback Invoked when a link is successfully resolved.
     */
    handleLink(callback: LinkHoppLinkCallback): void;
    /**
     * Check whether the app was launched via a deep link (cold start).
     *
     * @returns The resolved opening link, or `null` if unavailable or already
     * delivered through the warm-link listener.
     */
    getInitialLink(): Promise<LinkHoppLink | null>;
    /**
     * Resolve a LinkHopp short URL without triggering a listener. Returns
     * `null` if the link cannot be resolved. A later call can retry.
     */
    resolveLink(url: string): Promise<LinkHoppLink | null>;
    /**
     * Remove all listeners and release resources.
     * Call this in your root component's cleanup / unmount.
     */
    dispose(): void;
    /**
     * Reset the deferred-check flag. Useful for testing.
     */
    resetDeferredCheck(): Promise<void>;
    private requireInitialized;
    private resolveForDelivery;
    private requestDirectLink;
    /**
     * Send the match request to the worker endpoint.
     */
    private postMatch;
    /** Send the token to the server. Marks the install as checked on a definite answer. */
    private matchToken;
    /**
     * Android: read the Play Install Referrer string.
     * Returns undefined if no source could be read (package missing, error).
     */
    private readInstallReferrer;
    /**
     * iOS: read "linkhopp:<token>" from the clipboard. The server understands
     * the prefix, so the text is sent unchanged.
     */
    private readClipboardText;
    /**
     * iOS: clear the clipboard token after a successful match.
     */
    private clearClipboardToken;
    /**
     * Parse the link payload shared by install matching and direct resolution.
     */
    private parseLink;
}
/**
 * Global LinkHopp instance. Use this directly:
 *
 * ```ts
 * import { LinkHopp } from 'linkhopp-react-native';
 * LinkHopp.init({ apiKey: '...' });
 * ```
 */
export declare const LinkHopp: LinkHoppSDK;
export {};
//# sourceMappingURL=LinkHopp.d.ts.map