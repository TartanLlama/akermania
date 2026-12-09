declare module '@citation-js/name' {
    import type { CSLName } from '@citation-js/core';
    export function parse(name: string): CSLName;
}

declare module 'smartypants' {
    export function smartypants(text: string, attr?: string | number): string;
}
