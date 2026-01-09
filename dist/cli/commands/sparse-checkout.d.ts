/**
 * @fileoverview CLI command for sparse-checkout operations
 *
 * This module implements the `gitx sparse-checkout` command, providing
 * functionality to manage sparse checkouts for large repositories.
 *
 * @module cli/commands/sparse-checkout
 *
 * @example
 * ```bash
 * # Initialize sparse checkout with cone mode
 * gitx sparse-checkout init --cone
 *
 * # Add directories to sparse checkout
 * gitx sparse-checkout add src/ lib/
 *
 * # Set specific directories
 * gitx sparse-checkout set src/ tests/
 *
 * # List current patterns
 * gitx sparse-checkout list
 *
 * # Disable sparse checkout
 * gitx sparse-checkout disable
 * ```
 */
import type { CommandContext } from '../index';
/**
 * Handler for the sparse-checkout command.
 *
 * @description
 * Implements all sparse-checkout subcommands including init, set, add,
 * list, disable, and status.
 *
 * @param ctx - Command context
 *
 * @example
 * ```typescript
 * await sparseCheckoutCommand({
 *   cwd: '/path/to/repo',
 *   args: ['init', '--cone'],
 *   options: { cone: true },
 *   rawArgs: [],
 *   stdout: console.log,
 *   stderr: console.error
 * })
 * ```
 */
export declare function sparseCheckoutCommand(ctx: CommandContext): Promise<void>;
//# sourceMappingURL=sparse-checkout.d.ts.map