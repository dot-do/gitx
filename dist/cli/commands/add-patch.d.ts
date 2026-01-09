/**
 * @fileoverview gitx add -p (patch mode) implementation
 *
 * This module implements interactive staging for `gitx add -p`.
 * It allows users to selectively stage hunks of changes.
 *
 * @module cli/commands/add-patch
 */
import type { CommandContext } from '../index';
import { type InteractiveResult } from '../../core/interactive';
/**
 * Handle gitx add -p (patch mode).
 *
 * @param ctx - Command context
 */
export declare function addPatch(ctx: CommandContext): Promise<void>;
/**
 * Stage hunks non-interactively (for testing).
 *
 * @param cwd - Working directory
 * @param diffOutput - Diff output
 * @param hunkSelections - Map of file path to hunk indices to stage
 * @returns Result of staging
 */
export declare function stageHunksNonInteractive(cwd: string, diffOutput: string, hunkSelections: Map<string, number[]>): Promise<InteractiveResult>;
//# sourceMappingURL=add-patch.d.ts.map