/**
 * Optional-module loader. Every require() sits in its own try/catch: Metro
 * then treats the dependency as optional and the bundle builds even when the
 * package is not installed. Tests replace `loader.load`.
 */
export declare const loader: {
    load(name: string): any;
};
export declare const CLIPBOARD_PREFIX = "linkhopp:";
export declare const REFERRER_TOKEN_PATTERN: RegExp;
/**
 * Read the Play Install Referrer string without any native code of our own.
 * Tries, in order, the optional packages:
 *   1. expo-application            (getInstallReferrerAsync)
 *   2. react-native-play-install-referrer (PlayInstallReferrer.getInstallReferrerInfo)
 * Throws a clear error if neither is installed (caller logs it and falls back).
 */
export declare function getInstallReferrer(): Promise<string | null>;
export interface ClipboardLike {
    getString(): Promise<string>;
    setString(s: string): void;
}
/** iOS clipboard access (only used by redeemClipboardLink) via the optional @react-native-clipboard/clipboard. */
export declare function getClipboard(): ClipboardLike;
//# sourceMappingURL=referrer.d.ts.map