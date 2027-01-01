/**
 * @fileoverview Core Git Operations Subpath Barrel
 *
 * Targeted exports for core git operations: merge, blame, commit, and branch.
 *
 * @module core (operations)
 *
 * @example
 * ```typescript
 * import { merge, blame, createCommit, createBranch } from 'gitx.do/core'
 * ```
 */

// Merge Operations
export {
  merge,
  findMergeBase,
  resolveConflict,
  abortMerge,
  continueMerge,
  getMergeState,
  isMergeInProgress,
  mergeContent,
  isBinaryFile,
  type ConflictType,
  type MergeStrategy,
  type MergeStatus,
  type ConflictMarker,
  type MergeConflict,
  type MergeOptions,
  type MergeStats,
  type MergeResult,
  type MergeState,
  type ResolveOptions,
  type ResolveResult,
  type MergeOperationResult,
  type MergeStorage,
} from './merge'

// Blame Operations
export {
  blame,
  blameFile,
  blameLine,
  blameRange,
  getBlameForCommit,
  trackContentAcrossRenames,
  detectRenames,
  buildBlameHistory,
  formatBlame,
  parseBlameOutput,
  type BlameStorage,
  type BlameOptions,
  type BlameLineInfo,
  type BlameCommitInfo,
  type BlameEntry,
  type BlameResult,
  type BlameFormatOptions,
  type PathHistoryEntry,
  type BlameHistoryEntry,
} from './blame'

// Commit Operations
export {
  createCommit,
  amendCommit,
  buildCommitObject,
  formatCommitMessage,
  parseCommitMessage,
  validateCommitMessage,
  isCommitSigned,
  extractCommitSignature,
  addSignatureToCommit,
  isEmptyCommit,
  getCurrentTimezone,
  formatTimestamp,
  parseTimestamp,
  createAuthor,
  type CommitAuthor,
  type SigningOptions,
  type CommitOptions,
  type AmendOptions,
  type FormatOptions,
  type CommitResult,
  type ObjectStore,
} from './commit'

// Branch Operations
export {
  createBranch,
  deleteBranch,
  listBranches,
  renameBranch,
  checkoutBranch,
  getCurrentBranch,
  getBranchInfo,
  branchExists,
  setBranchTracking,
  getBranchTracking,
  removeBranchTracking,
  getDefaultBranch,
  setDefaultBranch,
  isValidBranchName,
  normalizeBranchName,
  type RefStore,
  type BranchOptions,
  type BranchCreateResult,
  type BranchDeleteOptions,
  type BranchDeleteResult,
  type BranchListOptions,
  type BranchInfo,
  type TrackingInfo,
  type BranchRenameOptions,
  type BranchRenameResult,
  type CheckoutOptions,
  type CheckoutResult,
  type SetTrackingResult,
  type RemoveTrackingResult,
} from './branch'

// Sparse Checkout Operations
export {
  SparseCheckout,
  compilePattern,
  filterEntries,
  filterTreeEntries,
  type SparsePattern,
  type SparseFilterResult,
} from './sparse-checkout'

// Worktree Operations
export {
  addWorktree,
  listWorktrees,
  removeWorktree,
  lockWorktree,
  unlockWorktree,
  moveWorktree,
  pruneWorktrees,
  getWorktreeHead,
  setWorktreeHead,
  type AddWorktreeOptions,
  type AddWorktreeResult,
  type WorktreeInfo,
  type RemoveWorktreeOptions,
  type RemoveWorktreeResult,
  type ListWorktreeOptions,
  type LockWorktreeOptions,
  type PruneWorktreeOptions,
  type PruneWorktreeResult,
  type MoveWorktreeOptions,
  type MoveWorktreeResult,
} from './worktree'

// Pull Request Operations
export {
  createPullRequest,
  getPullRequest,
  listPullRequests,
  updatePullRequestStatus,
  mergePullRequest,
  addReview,
  listReviews,
  getReviewState,
  dismissReview,
  initPullRequestSchema,
  PULL_REQUEST_SCHEMA_SQL,
  type PullRequestStatus,
  type ReviewState,
  type PullRequestMergeMethod,
  type PullRequestAuthor,
  type CreatePullRequestOptions,
  type PullRequestReview,
  type PullRequest,
  type ListPullRequestOptions,
  type MergePullRequestOptions,
  type MergePullRequestResult,
  type PullRequestStorage,
} from './pull-request'

// Mirror Operations
export {
  MirrorSync,
  pullMirror,
  pushMirror,
  matchRefPattern,
  filterRefs,
  type MirrorDirection,
  type ConflictStrategy,
  type MirrorRemote,
  type MirrorConfig,
  type RefSyncResult,
  type MirrorSyncResult,
  type MirrorState,
} from './mirror'

// Bisect Operations
export {
  bisectStart,
  bisectGood,
  bisectBad,
  bisectSkip,
  bisectNext,
  bisectReset,
  bisectLog,
  bisectVisualize,
  bisectRun,
  type BisectStatus,
  type BisectState,
  type BisectNextResult,
  type BisectStartOptions,
} from './bisect'

// Submodule Operations
export {
  GITLINK_MODE,
  GITMODULES_PATH,
  parseGitmodules,
  serializeGitmodules,
  isGitlink,
  createGitlinkEntry,
  getSubmodules,
  getSubmodule,
  parseGitmodulesBlob,
  createGitmodulesBlob,
  addSubmoduleConfig,
  removeSubmoduleConfig,
  updateSubmoduleConfig,
  isValidSubmodulePath,
  isValidSubmoduleUrl,
  type SubmoduleConfig,
  type SubmoduleEntry,
  type AddSubmoduleOptions,
  type AddSubmoduleResult,
} from './submodule'
