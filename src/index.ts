/**
 * @fileoverview gitx.do - Complete Git Implementation for Cloudflare Workers
 *
 * This is the main entry point for the gitx.do library, providing a complete
 * Git implementation designed to run on Cloudflare Workers with Durable Objects
 * and R2 storage.
 *
 * **Architecture Overview**:
 * - **Types**: Core Git object types (blob, tree, commit, tag)
 * - **Pack Operations**: Packfile format handling and index management
 * - **Git Operations**: Core commands (merge, blame, commit, branch)
 * - **MCP Integration**: Model Context Protocol for AI assistant integration
 * - **Wire Protocol**: Git Smart HTTP protocol implementation
 * - **Storage**: R2 packfile storage and object indexing
 * - **Tiered Storage**: Hot/Warm/Cold storage with migration
 *
 * @module gitx.do
 *
 * @example
 * ```typescript
 * import {
 *   // Types
 *   type CommitObject,
 *   parseCommit,
 *   serializeCommit,
 *
 *   // Operations
 *   createCommit,
 *   merge,
 *   blame,
 *
 *   // Storage
 *   R2PackStorage,
 *   ObjectIndex,
 *
 *   // Wire Protocol
 *   handleInfoRefs,
 *   handleUploadPack,
 * } from 'gitx.do'
 *
 * // Create a commit
 * const commit = await createCommit(storage, {
 *   tree: treeSha,
 *   parents: [parentSha],
 *   message: 'Add new feature',
 *   author: { name: 'Alice', email: 'alice@example.com' }
 * })
 * ```
 */

// =============================================================================
// Types - Core Git object types and interfaces
// =============================================================================

/**
 * Git object types and serialization.
 *
 * @description
 * Core types for Git objects (blob, tree, commit, tag) including:
 * - Type definitions for each object type
 * - Type guard functions for runtime type checking
 * - Serialization functions for converting to Git format
 * - Deserialization functions for parsing Git format
 *
 * @example
 * ```typescript
 * import { isCommit, parseCommit, serializeCommit } from 'gitx.do'
 *
 * // Parse raw commit data
 * const commit = parseCommit(rawData)
 *
 * // Check type at runtime
 * if (isCommit(obj)) {
 *   console.log(obj.message)
 * }
 * ```
 */
export {
  // Object types
  type ObjectType,
  type GitObject,
  type BlobObject,
  type TreeObject,
  type TreeEntry,
  type CommitObject,
  type TagObject,
  type Author,
  // Type guards
  isBlob,
  isTree,
  isCommit,
  isTag,
  // Validation constants
  SHA_PATTERN,
  VALID_MODES,
  // Validation functions
  isValidSha,
  isValidObjectType,
  isValidMode,
  validateTreeEntry,
  validateAuthor,
  validateCommit,
  validateTag,
  // Serialization
  serializeBlob,
  serializeTree,
  serializeCommit,
  serializeTag,
  // Deserialization
  parseBlob,
  parseTree,
  parseCommit,
  parseTag,
} from './types/objects'

/**
 * Storage interface types and validation.
 *
 * @description
 * Core storage interfaces for Git object stores and commit providers:
 * - {@link ObjectStore}: Full-featured object storage with refs
 * - {@link BasicObjectStore}: Minimal object CRUD
 * - {@link RefObjectStore}: Object store with ref management
 * - {@link TreeDiffObjectStore}: Specialized for tree operations
 * - {@link CommitProvider}: Commit retrieval interface
 * - {@link BasicCommitProvider}: Minimal commit access
 *
 * Plus validation helpers for storage operations.
 *
 * @example
 * ```typescript
 * import {
 *   type ObjectStore,
 *   validateRefName,
 *   assertValidSha
 * } from 'gitx.do'
 *
 * // Validate before storing
 * assertValidSha(treeSha, 'tree')
 * const refResult = validateRefName('refs/heads/main')
 * ```
 */
export {
  // Validation result type
  type ValidationResult,
  // Validation functions
  validateRefName,
  validateRefUpdate,
  validateStoreParams,
  assertValidSha,
  assertValidRefName,
  // Storage interfaces
  type ObjectStore as StorageObjectStore,
  type BasicObjectStore,
  type RefObjectStore,
  type TreeDiffObjectStore,
  type CommitProvider,
  type BasicCommitProvider,
} from './types/storage'

// =============================================================================
// Pack Operations - Packfile format and index handling
// =============================================================================

/**
 * Packfile format handling.
 *
 * @description
 * Functions for reading and writing Git packfiles including:
 * - Pack header parsing and creation
 * - Variable-length integer encoding/decoding
 * - Object type and size encoding
 *
 * @example
 * ```typescript
 * import { createPackfile, parsePackHeader } from 'gitx.do'
 *
 * // Create a packfile from objects
 * const packData = await createPackfile(objects)
 *
 * // Parse pack header
 * const header = parsePackHeader(packData)
 * console.log(`Pack contains ${header.objectCount} objects`)
 * ```
 */
export {
  // Constants
  PACK_SIGNATURE,
  PACK_VERSION,
  // Enums
  PackObjectType,
  // Type conversions
  packObjectTypeToString,
  stringToPackObjectType,
  // Variable-length encoding
  encodeVarint,
  decodeVarint,
  encodeTypeAndSize,
  decodeTypeAndSize,
  // Pack header
  parsePackHeader,
  parsePackObject,
  createPackfile,
  // Types
  type PackHeader,
  type ParsedPackObject,
  type PackableObject,
} from './pack/format'

/**
 * Pack index operations.
 *
 * @description
 * Functions for reading and writing pack index files (.idx) including:
 * - Index parsing and creation
 * - Object lookup by SHA
 * - CRC32 calculation for verification
 *
 * @example
 * ```typescript
 * import { createPackIndex, lookupObject } from 'gitx.do'
 *
 * // Create index for a packfile
 * const index = await createPackIndex(packData)
 *
 * // Look up an object
 * const result = lookupObject(index, sha)
 * if (result) {
 *   console.log(`Object at offset ${result.offset}`)
 * }
 * ```
 */
export {
  // Constants
  PACK_INDEX_SIGNATURE,
  PACK_INDEX_MAGIC,
  PACK_INDEX_VERSION,
  LARGE_OFFSET_THRESHOLD,
  // Main functions
  parsePackIndex,
  createPackIndex,
  lookupObject,
  verifyPackIndex,
  serializePackIndex,
  // Utility functions
  getFanoutRange,
  calculateCRC32,
  binarySearchObjectId,
  binarySearchSha,
  parseFanoutTable,
  readPackOffset,
  // Types
  type PackIndexEntry,
  type PackIndex,
  type PackIndexLookupResult,
  type CreatePackIndexOptions,
  type PackedObject,
} from './pack/index'

/**
 * Delta base cache for pack file operations.
 *
 * @description
 * LRU cache for delta base objects to accelerate pack unpacking.
 * Caches resolved base objects to avoid repeated decompression
 * during delta chain processing.
 *
 * @example
 * ```typescript
 * import { DeltaBaseCache, createDefaultDeltaBaseCache } from 'gitx.do'
 *
 * // Create cache with Git's default 96MB limit
 * const cache = createDefaultDeltaBaseCache()
 *
 * // Cache a resolved base object
 * cache.setByOffset(1024, {
 *   type: PackObjectType.OBJ_BLOB,
 *   data: blobData,
 *   size: blobData.length
 * })
 *
 * // Retrieve cached base for delta application
 * const base = cache.getByOffset(1024)
 * if (base) {
 *   const target = applyDelta(base.data, deltaData)
 * }
 * ```
 */
export {
  // Main class
  DeltaBaseCache,
  // Factory functions
  createDefaultDeltaBaseCache,
  createSmallDeltaBaseCache,
  createLargeDeltaBaseCache,
  // Types
  type DeltaBaseCacheEntry,
  type DeltaBaseCacheOptions,
  type DeltaBaseCacheStats,
  type CacheKeyType,
} from './pack/delta-base-cache'

// =============================================================================
// Git Operations - Core git commands (merge, blame, commit, branch)
// =============================================================================

/**
 * Merge operations.
 *
 * @description
 * Functions for performing Git merges including:
 * - Three-way merge algorithm
 * - Merge base finding
 * - Conflict detection and resolution
 * - Content merging for text files
 *
 * @example
 * ```typescript
 * import { merge, findMergeBase, resolveConflict } from 'gitx.do'
 *
 * // Find merge base
 * const base = await findMergeBase(storage, commit1, commit2)
 *
 * // Perform merge
 * const result = await merge(storage, {
 *   ours: 'main',
 *   theirs: 'feature',
 *   strategy: 'recursive'
 * })
 *
 * if (result.conflicts.length > 0) {
 *   // Handle conflicts
 * }
 * ```
 */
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
  // Types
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
} from './ops/merge'

/**
 * Blame operations.
 *
 * @description
 * Functions for git blame functionality including:
 * - Line-by-line attribution
 * - Rename tracking across history
 * - Range-based blame
 * - Blame output formatting
 *
 * @example
 * ```typescript
 * import { blame, blameFile, formatBlame } from 'gitx.do'
 *
 * // Get blame for a file
 * const result = await blameFile(storage, 'src/index.ts', { commit: 'HEAD' })
 *
 * // Format for display
 * const output = formatBlame(result, { showEmail: true })
 * ```
 */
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
  // Types
  type BlameStorage,
  type BlameOptions,
  type BlameLineInfo,
  type BlameCommitInfo,
  type BlameEntry,
  type BlameResult,
  type BlameFormatOptions,
  type PathHistoryEntry,
  type BlameHistoryEntry,
} from './ops/blame'

/**
 * Commit operations.
 *
 * @description
 * Functions for creating and working with commits including:
 * - Commit creation and amendment
 * - Commit message formatting and validation
 * - Signature handling (GPG)
 * - Author/timestamp utilities
 *
 * @example
 * ```typescript
 * import { createCommit, createAuthor, formatTimestamp } from 'gitx.do'
 *
 * const author = createAuthor('Alice', 'alice@example.com')
 * const commit = await createCommit(storage, {
 *   tree: treeSha,
 *   parents: [parentSha],
 *   author,
 *   message: 'Add new feature'
 * })
 * ```
 */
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
  // Types
  type CommitAuthor,
  type SigningOptions,
  type CommitOptions,
  type AmendOptions,
  type FormatOptions,
  type CommitResult,
  type ObjectStore,
} from './ops/commit'

/**
 * Branch operations.
 *
 * @description
 * Functions for branch management including:
 * - Branch creation, deletion, and renaming
 * - Branch listing and filtering
 * - Upstream tracking configuration
 * - Branch validation
 *
 * @example
 * ```typescript
 * import { createBranch, listBranches, getCurrentBranch } from 'gitx.do'
 *
 * // Create a new branch
 * await createBranch(storage, 'feature/new-thing', { startPoint: 'main' })
 *
 * // List all branches
 * const branches = await listBranches(storage, { includeRemotes: true })
 *
 * // Get current branch
 * const current = await getCurrentBranch(storage)
 * ```
 */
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
  // Types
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
} from './ops/branch'

// =============================================================================
// MCP (Model Context Protocol) - AI assistant integration
// =============================================================================

/**
 * MCP tool definitions.
 *
 * @description
 * Tools for integrating with AI assistants via MCP including:
 * - Tool registration and discovery
 * - Input validation
 * - Tool invocation
 *
 * @example
 * ```typescript
 * import { gitTools, invokeTool, validateToolInput } from 'gitx.do'
 *
 * // List available tools
 * const tools = gitTools
 *
 * // Validate and invoke a tool
 * if (validateToolInput('git_status', input)) {
 *   const result = await invokeTool('git_status', input, context)
 * }
 * ```
 */
export {
  // Tool definitions
  gitTools,
  registerTool,
  validateToolInput,
  invokeTool,
  listTools,
  getTool,
  // Types
  type JSONSchema,
  type MCPToolResult,
  type MCPToolHandler,
  type MCPTool,
} from './mcp/tools'

/**
 * MCP adapter.
 *
 * @description
 * Adapter for MCP protocol communication including:
 * - Request/response handling
 * - Capability negotiation
 * - Error handling
 *
 * @example
 * ```typescript
 * import { createMCPAdapter, MCPError, MCPErrorCode } from 'gitx.do'
 *
 * const adapter = createMCPAdapter({
 *   name: 'gitx.do',
 *   version: '1.0.0'
 * })
 *
 * const response = await adapter.handleRequest(request)
 * ```
 */
export {
  // Adapter
  MCPAdapter,
  createMCPAdapter,
  MCPError,
  MCPErrorCode,
  // Types
  type MCPCapability,
  type MCPServerConfig,
  type MCPRequest,
  type MCPResponse,
  type MCPToolInfo,
  type MCPResourceInfo,
  type MCPPromptArgument,
  type MCPPromptInfo,
} from './mcp/adapter'

// =============================================================================
// Wire Protocol - Git Smart HTTP protocol implementation
// =============================================================================

/**
 * Smart HTTP protocol handlers.
 *
 * @description
 * Functions for handling Git Smart HTTP protocol including:
 * - Info/refs endpoint handling
 * - Upload-pack (fetch/clone)
 * - Receive-pack (push)
 * - Capability negotiation
 *
 * @example
 * ```typescript
 * import { handleInfoRefs, handleUploadPack, handleReceivePack } from 'gitx.do'
 *
 * // Handle info/refs request
 * const refs = await handleInfoRefs(request, { service: 'git-upload-pack' })
 *
 * // Handle fetch request
 * const pack = await handleUploadPack(request, storage)
 * ```
 */
export {
  // Request handlers
  handleInfoRefs,
  handleUploadPack,
  handleReceivePack,
  // Formatting
  formatRefAdvertisement,
  formatUploadPackResponse,
  formatReceivePackResponse,
  // Parsing
  parseUploadPackRequest,
  parseReceivePackRequest,
  parseCapabilities,
  capabilitiesToStrings,
  // Utilities
  validateContentType,
  createErrorResponse,
  // Constants
  CONTENT_TYPE_UPLOAD_PACK_ADVERTISEMENT,
  CONTENT_TYPE_RECEIVE_PACK_ADVERTISEMENT,
  CONTENT_TYPE_UPLOAD_PACK_REQUEST,
  CONTENT_TYPE_UPLOAD_PACK_RESULT,
  CONTENT_TYPE_RECEIVE_PACK_REQUEST,
  CONTENT_TYPE_RECEIVE_PACK_RESULT,
  ZERO_SHA,
  // Types
  type GitService,
  type HTTPMethod,
  type GitRef,
  type ServerCapabilities,
  type SmartHTTPRequest,
  type SmartHTTPResponse,
  type SmartHTTPError,
  type RepositoryProvider,
  type RefUpdateCommand,
  type ReceivePackResult,
} from './wire/smart-http'

/**
 * Pkt-line encoding/decoding.
 *
 * @description
 * Functions for Git pkt-line format handling including:
 * - Line encoding/decoding
 * - Flush and delimiter packets
 * - Stream processing
 *
 * @example
 * ```typescript
 * import { encodePktLine, decodePktLine, FLUSH_PKT } from 'gitx.do'
 *
 * // Encode a line
 * const encoded = encodePktLine('want abc123')
 *
 * // Decode a line
 * const { line, remaining } = decodePktLine(data)
 * ```
 */
export {
  // Encoding/decoding
  encodePktLine,
  decodePktLine,
  encodeFlushPkt,
  encodeDelimPkt,
  pktLineStream,
  // Constants
  FLUSH_PKT,
  DELIM_PKT,
  MAX_PKT_LINE_DATA,
} from './wire/pkt-line'

/**
 * Credential helper support.
 *
 * @description
 * Functions for credential helper integration including:
 * - Credential serialization/parsing
 * - Helper protocol support (fill, approve, reject)
 * - In-memory credential caching
 * - Git config parsing
 *
 * @example
 * ```typescript
 * import {
 *   CredentialHelper,
 *   fillCredentials,
 *   parseGitCredentialConfig
 * } from 'gitx.do'
 *
 * const helper = new CredentialHelper({ helpers: ['store', 'cache'] })
 * const result = await helper.fill('https://github.com/user/repo.git')
 *
 * if (result.found) {
 *   // Use result.credential for authentication
 *   await helper.approve(result.credential)
 * }
 * ```
 */
export {
  // Classes
  CredentialHelper,
  CredentialCache,
  // Serialization
  serializeCredential,
  parseCredential,
  parseUrlToCredential,
  // Config parsing
  parseGitCredentialConfig,
  createCredentialHelperFromConfig,
  // Standalone functions
  fillCredentials,
  approveCredentials,
  rejectCredentials,
  // Constants
  KNOWN_HELPERS,
  DEFAULT_HELPER_TIMEOUT,
  // Types
  type Credential,
  type CredentialProtocol,
  type CredentialOperation,
  type CredentialHelperConfig,
  type CredentialUrlConfig,
  type CredentialFillResult,
  type CredentialActionResult,
  type CredentialHelperExecutor,
  type CredentialHelperExecuteResult,
} from './wire/credential-helper'

// =============================================================================
// Storage - R2 packfile storage and object indexing
// =============================================================================

/**
 * R2 pack storage.
 *
 * @description
 * Functions for storing packfiles in Cloudflare R2 including:
 * - Packfile upload/download
 * - Multi-pack index management
 * - Pack locking for concurrent access
 *
 * @example
 * ```typescript
 * import { R2PackStorage, uploadPackfile, listPackfiles } from 'gitx.do'
 *
 * const storage = new R2PackStorage(r2Bucket, { prefix: 'git/packs' })
 *
 * // Upload a packfile
 * const result = await uploadPackfile(storage, packData, { withIndex: true })
 *
 * // List all packfiles
 * const packs = await listPackfiles(storage)
 * ```
 */
export {
  // Class
  R2PackStorage,
  R2PackError,
  // Standalone functions
  uploadPackfile,
  downloadPackfile,
  getPackfileMetadata,
  listPackfiles,
  deletePackfile,
  createMultiPackIndex,
  parseMultiPackIndex,
  lookupObjectInMultiPack,
  acquirePackLock,
  releasePackLock,
  // Types
  type R2PackStorageOptions,
  type PackfileUploadResult,
  type PackfileMetadata,
  type DownloadPackfileOptions,
  type DownloadPackfileResult,
  type UploadPackfileOptions,
  type MultiPackIndexEntry,
  type MultiPackIndex,
  type PackLock,
  type AcquireLockOptions,
  type ListPackfilesResult,
} from './storage/r2-pack'

/**
 * Object index.
 *
 * @description
 * Functions for tracking object locations across storage tiers including:
 * - Location recording and lookup
 * - Batch operations
 * - Statistics
 *
 * @example
 * ```typescript
 * import { ObjectIndex, recordLocation, lookupLocation } from 'gitx.do'
 *
 * const index = new ObjectIndex(storage)
 *
 * // Record object location
 * await recordLocation(index, sha, { tier: 'hot', location: 'local' })
 *
 * // Look up location
 * const location = await lookupLocation(index, sha)
 * ```
 */
export {
  // Class
  ObjectIndex,
  // Standalone functions
  recordLocation,
  lookupLocation,
  batchLookup,
  getStats,
  // Types
  type StorageTier,
  type ObjectLocation,
  type ObjectIndexStats,
  type BatchLookupResult,
  type RecordLocationOptions,
} from './storage/object-index'

// =============================================================================
// Tiered Storage - Hot/Warm/Cold storage with migration
// =============================================================================

/**
 * Tier migration.
 *
 * @description
 * Functions for managing object migration between storage tiers including:
 * - Migration policies
 * - Access tracking
 * - Concurrent access handling
 *
 * @example
 * ```typescript
 * import { TierMigrator, AccessTracker } from 'gitx.do'
 *
 * const tracker = new AccessTracker(storage)
 * await tracker.recordAccess(sha)
 *
 * const migrator = new TierMigrator(storage, { policy: 'lru' })
 * await migrator.migrate(sha, 'hot', 'warm')
 * ```
 */
export {
  // Classes
  TierMigrator,
  AccessTracker,
  MigrationError,
  MigrationRollback,
  ConcurrentAccessHandler,
  // Types
  type MigrationPolicy,
  type MigrationState,
  type MigrationProgress,
  type MigrationJob,
  type MigrationResult,
  type BatchMigrationResult,
  type BatchMigrationOptions,
  type MigrateOptions,
  type MigrationHistoryEntry,
  type AccessPattern,
  type AccessStats,
  type ObjectIdentificationCriteria,
  type DecayOptions,
  type AccessMetrics,
} from './tiered/migration'

/**
 * Tiered read path.
 *
 * @description
 * Functions for reading objects across storage tiers including:
 * - Automatic tier traversal
 * - Caching strategies
 * - Read optimization
 *
 * @example
 * ```typescript
 * import { TieredReader, type TieredStorageConfig } from 'gitx.do'
 *
 * const config: TieredStorageConfig = {
 *   hot: { backend: hotBackend, maxSize: 1_000_000 },
 *   warm: { backend: warmBackend },
 *   cold: { backend: coldBackend }
 * }
 *
 * const reader = new TieredReader(config)
 * const result = await reader.read(sha)
 * ```
 */
export {
  // Class
  TieredReader,
  TieredObjectStoreStub,
  // Types
  type StoredObject,
  type TierConfig,
  type TieredStorageConfig,
  type ReadResult,
  type TieredObjectStore,
  type HotTierBackend,
  type WarmTierBackend,
  type ColdTierBackend,
} from './tiered/read-path'

// =============================================================================
// Core - File system monitoring and performance optimizations
// =============================================================================

/**
 * FSMonitor - File system monitoring integration.
 *
 * @description
 * Provides file system monitoring integration for faster git status operations:
 * - Integration with OS file system monitoring APIs (fsevents/inotify)
 * - Support for core.fsmonitor configuration
 * - Cache file system state for faster status checks
 * - Hook into watchman or built-in fsevents
 * - Reduce stat() calls on large repositories
 *
 * @example
 * ```typescript
 * import { FSMonitor, createFSMonitor, readFSMonitorConfig } from 'gitx.do'
 *
 * // Create and start a monitor
 * const monitor = await createFSMonitor('/path/to/repo', {
 *   hookPath: true, // Use built-in monitoring
 *   refreshIntervalMs: 1000
 * })
 *
 * // Check if a file has changed
 * const hasChanges = await monitor.hasFileChanged('src/main.ts')
 *
 * // Get all changed files since last refresh
 * const changedFiles = await monitor.getChangedFiles()
 *
 * // When done
 * await monitor.stop()
 * ```
 */
export {
  // Main class
  FSMonitor,
  // Error class
  FSMonitorError,
  // Factory functions
  createFSMonitor,
  // Configuration functions
  readFSMonitorConfig,
  writeFSMonitorConfig,
  parseFSMonitorConfigFromGitConfig,
  // Status integration helpers
  queryStatusOptimized,
  createOptimizedChecker,
  // Types
  type FSMonitorHookVersion,
  type FSMonitorProvider,
  type FSMonitorConfig,
  type FSMonitorEvent,
  type FSMonitorCacheEntry,
  type FSMonitorCache,
  type FSMonitorState,
  type FSMonitorConfigReader,
  type FSMonitorErrorCode,
} from './core/fsmonitor'
