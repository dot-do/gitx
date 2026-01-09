/**
 * @fileoverview Central Interface Definitions
 *
 * This module consolidates common interface patterns used across the gitx codebase.
 * It provides the canonical definitions for:
 *
 * - **ValidationResult**: Standard result type for validation functions
 * - **RefStore**: Interface for branch operations (from ops/branch)
 * - **WireObjectStore**: Specialized ObjectStore for wire protocol operations
 *
 * Note: The primary ObjectStore interfaces remain in types/storage.ts as they are
 * the canonical source and already well-documented with proper layered design.
 *
 * @module types/interfaces
 *
 * @example
 * ```typescript
 * import type { ValidationResult, RefStore } from './types/interfaces'
 *
 * function validateInput(value: string): ValidationResult {
 *   if (!value) {
 *     return { isValid: false, error: 'Value is required' }
 *   }
 *   return { isValid: true }
 * }
 * ```
 */
export {};
//# sourceMappingURL=interfaces.js.map