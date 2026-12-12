declare module '@citation-js/name' {
    import type { CSLName } from '@citation-js/core';
    export function parse(name: string): CSLName;
}

declare module 'smartypants' {
    export function smartypants(text: string, attr?: string | number): string;
}

declare module 'link-check' {
    export interface LinkCheckResult {
        link: string;
        status: 'alive' | 'dead';
        statusCode: number;
        err: Error | null;
    }
    export interface LinkCheckOptions {
        timeout?: string;
        user_agent?: string;
        headers?: Record<string, string>;
        aliveStatusCodes?: (number | RegExp)[];
        retryOn429?: boolean;
        retryCount?: number;
        fallbackRetryDelay?: string;
    }
    export default function linkCheck(
        link: string,
        opts: LinkCheckOptions,
        callback: (err: Error | null, result: LinkCheckResult) => void,
    ): void;
}
