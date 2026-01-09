/**
 * @fileoverview gitx reset -p (patch mode) implementation
 *
 * This module implements interactive unstaging for `gitx reset -p`.
 * It allows users to selectively unstage hunks of changes.
 *
 * @module cli/commands/reset-patch
 */
import type { CommandContext } from '../index';
import { type InteractiveResult } from '../../core/interactive';
/**
 * Handle gitx reset -p (patch mode).
 *
 * @param ctx - Command context
 */
export declare function resetPatch(ctx: CommandContext): Promise<void>;
/**
 * Unstage hunks non-interactively (for testing).
 *
 * @param cwd - Working directory
 * @param diffOutput - Diff output
 * @param hunkSelections - Map of file path to hunk indices to unstage
 * @returns Result of unstaging
 */
export declare function unstageHunksNonInteractive(cwd: string, diffOutput: string, hunkSelections: Map<string, number[]>): Promise<InteractiveResult>;
//# sourceMappingURL=reset-patch.d.ts.map