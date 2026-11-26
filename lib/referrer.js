"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.REFERRER_TOKEN_PATTERN = exports.CLIPBOARD_PREFIX = exports.loader = void 0;
exports.getInstallReferrer = getInstallReferrer;
exports.getClipboard = getClipboard;
const react_native_1 = require("react-native");
/**
 * Optional-module loader. Every require() sits in its own try/catch: Metro
 * then treats the dependency as optional and the bundle builds even when the
 * package is not installed. Tests replace `loader.load`.
 */
exports.loader = {
    load(name) {
        switch (name) {
            case 'expo-application':
                try {
                    return require('expo-application');
                }
                catch {
                    throw new Error(`Cannot find module '${name}'`);
                }
            case 'react-native-play-install-referrer':
                try {
                    return require('react-native-play-install-referrer');
                }
                catch {
                    throw new Error(`Cannot find module '${name}'`);
                }
            case '@react-native-clipboard/clipboard':
                try {
                    return require('@react-native-clipboard/clipboard');
                }
                catch {
                    throw new Error(`Cannot find module '${name}'`);
                }
            default:
                throw new Error(`Cannot find module '${name}'`);
        }
    },
};
exports.CLIPBOARD_PREFIX = 'linkhopp:';
exports.REFERRER_TOKEN_PATTERN = /linkhopp_token=([a-zA-Z0-9]{8,})/;
/**
 * Read the Play Install Referrer string without any native code of our own.
 * Tries, in order, the optional packages:
 *   1. expo-application            (getInstallReferrerAsync)
 *   2. react-native-play-install-referrer (PlayInstallReferrer.getInstallReferrerInfo)
 * Throws a clear error if neither is installed (caller logs it and falls back).
 */
async function getInstallReferrer() {
    try {
        // eslint-disable-next-line @typescript-eslint/no-var-requires
        const Application = exports.loader.load('expo-application');
        if (typeof Application?.getInstallReferrerAsync === 'function') {
            return (await Application.getInstallReferrerAsync()) ?? null;
        }
    }
    catch (e) {
        if (!isModuleMissing(e))
            throw e;
    }
    try {
        // eslint-disable-next-line @typescript-eslint/no-var-requires
        const mod = exports.loader.load('react-native-play-install-referrer');
        const PIR = mod?.PlayInstallReferrer ?? mod?.default;
        if (PIR?.getInstallReferrerInfo) {
            return await new Promise((resolve, reject) => {
                PIR.getInstallReferrerInfo((info, error) => error ? reject(error) : resolve(info?.installReferrer ?? null));
            });
        }
    }
    catch (e) {
        if (!isModuleMissing(e))
            throw e;
    }
    // Legacy: a self-written native module named LinkHoppInstallReferrer.
    const legacy = react_native_1.NativeModules.LinkHoppInstallReferrer;
    if (legacy?.getInstallReferrer) {
        return (await legacy.getInstallReferrer()) ?? null;
    }
    throw new Error('LinkHopp: no Install Referrer source found. Run "npx expo install expo-application" ' +
        '(or "npm install react-native-play-install-referrer"). ' +
        'Without it Android cannot read the install referrer.');
}
/** iOS clipboard access (only used by redeemClipboardLink) via the optional @react-native-clipboard/clipboard. */
function getClipboard() {
    try {
        const mod = exports.loader.load('@react-native-clipboard/clipboard');
        return mod?.default ?? mod;
    }
    catch {
        throw new Error('LinkHopp: @react-native-clipboard/clipboard is not installed.');
    }
}
function isModuleMissing(e) {
    const msg = String(e?.message ?? e);
    return /Cannot find module|Unable to resolve module|Requiring unknown module/i.test(msg);
}
//# sourceMappingURL=referrer.js.map