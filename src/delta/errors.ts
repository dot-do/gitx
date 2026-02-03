/**
 * @fileoverview Custom error types for the delta layer.
 *
 * @module delta/errors
 */

import { GitXError } from '../errors'

export class DeltaError extends GitXError {
  constructor(message: string, code: string = 'DELTA_ERROR') {
    super(message, code)
    this.name = 'DeltaError'
  }
}

export class DeltaVersionError extends DeltaError {
  constructor(
    public readonly version: number,
    public readonly maxVersion: number,
  ) {
    super(`Invalid version ${version}: max is ${maxVersion}`, 'DELTA_VERSION_ERROR')
    this.name = 'DeltaVersionError'
  }
}
