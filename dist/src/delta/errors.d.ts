/**
 * @fileoverview Custom error types for the delta layer.
 *
 * @module delta/errors
 */
import { GitXError } from '../errors';
export declare class DeltaError extends GitXError {
    constructor(message: string, code?: string);
}
export declare class DeltaVersionError extends DeltaError {
    readonly version: number;
    readonly maxVersion: number;
    constructor(version: number, maxVersion: number);
}
//# sourceMappingURL=errors.d.ts.map