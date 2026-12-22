export interface FingerprintOptions {
    /** Optional public namespace within the current origin, e.g. "poll:42". */
    scope?: string;
}
export type Signal = 'canvas' | 'webgl' | 'audio' | 'intl' | 'navigator';
export type FingerprintResult = {
    version: 1;
} & ({
    status: 'complete' | 'partial';
    visitorId: string;
    missing: Signal[];
} | {
    status: 'unavailable';
    visitorId: null;
    reason: 'environment' | 'crypto' | 'signals';
});
/** Compute a local, origin- and namespace-scoped hint. Never use as proof of identity. */
export declare function getGuestFingerprint({ scope }?: FingerprintOptions): Promise<FingerprintResult>;
