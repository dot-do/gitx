/**
 * @fileoverview Custom error types for the delta layer.
 *
 * @module delta/errors
 */
import { GitXError } from '../errors';
export class DeltaError extends GitXError {
    constructor(message, code = 'DELTA_ERROR') {
        super(message, code);
        this.name = 'DeltaError';
    }
}
export class DeltaVersionError extends DeltaError {
    version;
    maxVersion;
    constructor(version, maxVersion) {
        super(`Invalid version ${version}: max is ${maxVersion}`, 'DELTA_VERSION_ERROR');
        this.version = version;
        this.maxVersion = maxVersion;
        this.name = 'DeltaVersionError';
    }
}
//# sourceMappingURL=errors.js.map