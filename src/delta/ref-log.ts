/**
 * @fileoverview Delta transaction log for ref updates.
 *
 * Each ref update creates a new log entry with version, ref_name, old_sha,
 * new_sha, and timestamp. The log is stored as append-only Parquet on R2.
 * Current state is reconstructed by replaying the log.
 *
 * This module also provides mapping between git commits and Delta transactions,
 * enabling:
 * - Time travel queries (find refs at a specific git commit)
 * - Audit trails (track which commits changed which refs)
 * - Branch/merge semantics mapped to Delta log fork/merge
 *
 * @module delta/ref-log
 */

import { parquetWriteBuffer } from 'hyparquet-writer'
import { parquetReadObjects } from 'hyparquet'

// ============================================================================
// Types
// ============================================================================

/** A single ref log entry. */
export interface RefLogEntry {
  /** Monotonically increasing version number */
  version: number
  /** Ref name (e.g., "refs/heads/main") */
  ref_name: string
  /** Previous SHA (empty string for creation) */
  old_sha: string
  /** New SHA (empty string for deletion) */
  new_sha: string
  /** Unix timestamp in milliseconds */
  timestamp: number
}

/** Current state of a ref after replaying the log. */
export interface RefState {
  ref_name: string
  sha: string
  version: number
}

/** R2-like bucket interface (subset used by RefLog). */
export interface RefLogBucket {
  put(key: string, value: ArrayBuffer | Uint8Array): Promise<unknown>
  get(key: string): Promise<{ arrayBuffer(): Promise<ArrayBuffer> } | null>
  list(options: { prefix: string }): Promise<{ objects: { key: string }[] }>
}

/** Mapping from git commit SHA to Delta transaction version. */
export interface CommitTransaction {
  /** Git commit SHA (40 hex chars) */
  commit_sha: string
  /** Delta transaction version that includes this commit */
  version: number
  /** Ref that was updated to point to this commit */
  ref_name: string
  /** Timestamp of the transaction */
  timestamp: number
}

/** Options for loading RefLog from storage. */
export interface LoadOptions {
  /** If true, only load the latest log file (default: false - load all) */
  latestOnly?: boolean
  /** Maximum number of log files to load (default: unlimited) */
  maxFiles?: number
}

// ============================================================================
// Parquet Schema for Ref Log
// ============================================================================

const REF_LOG_SCHEMA = [
  { name: 'root', num_children: 5 },
  { name: 'version', type: 'INT64' as const, repetition_type: 'REQUIRED' as const },
  { name: 'ref_name', type: 'BYTE_ARRAY' as const, repetition_type: 'REQUIRED' as const, converted_type: 'UTF8' as const },
  { name: 'old_sha', type: 'BYTE_ARRAY' as const, repetition_type: 'REQUIRED' as const, converted_type: 'UTF8' as const },
  { name: 'new_sha', type: 'BYTE_ARRAY' as const, repetition_type: 'REQUIRED' as const, converted_type: 'UTF8' as const },
  { name: 'timestamp', type: 'INT64' as const, repetition_type: 'REQUIRED' as const, logical_type: { type: 'TIMESTAMP' as const, isAdjustedToUTC: true, unit: 'MILLIS' as const } },
]

// ============================================================================
// RefLog Class
// ============================================================================

export class RefLog {
  private entries: RefLogEntry[] = []
  private nextVersion: number = 1
  private bucket: RefLogBucket | null
  private prefix: string
  private snapshotInterval: number = 100
  private latestSnapshot?: { version: number; state: Map<string, RefState> }

  constructor(bucket: RefLogBucket | null, prefix: string, options?: { snapshotInterval?: number }) {
    this.bucket = bucket
    this.prefix = prefix
    if (options?.snapshotInterval !== undefined) {
      this.snapshotInterval = options.snapshotInterval
    }
  }

  /** Get the current version (number of entries). */
  get version(): number {
    return this.nextVersion - 1
  }

  /** Get all entries. */
  getEntries(): ReadonlyArray<RefLogEntry> {
    return this.entries
  }

  /** Get entries starting from a specific version (inclusive). */
  getEntriesFrom(fromVersion: number): RefLogEntry[] {
    return this.entries.filter(e => e.version >= fromVersion)
  }

  /**
   * Append a ref update to the log.
   * Returns the new entry with assigned version.
   */
  append(ref_name: string, old_sha: string, new_sha: string, timestamp?: number): RefLogEntry {
    const entry: RefLogEntry = {
      version: this.nextVersion++,
      ref_name,
      old_sha,
      new_sha,
      timestamp: timestamp ?? Date.now(),
    }
    this.entries.push(entry)

    // Auto-checkpoint every snapshotInterval entries
    if (this.entries.length % this.snapshotInterval === 0) {
      this.checkpoint()
    }

    return entry
  }

  /**
   * Replay the log to compute current ref states.
   * Applies entries in order; deletions (new_sha='') remove the ref.
   */
  replayState(): Map<string, RefState> {
    // Start from snapshot if available
    let state: Map<string, RefState>
    let startIndex: number

    if (this.latestSnapshot) {
      // Clone snapshot state so we don't mutate the cached copy
      state = new Map(this.latestSnapshot.state)
      // Find the index of the first entry after the snapshot version
      startIndex = this.entries.findIndex(e => e.version > this.latestSnapshot!.version)
      if (startIndex === -1) {
        // All entries are covered by the snapshot
        return state
      }
    } else {
      state = new Map<string, RefState>()
      startIndex = 0
    }

    for (let i = startIndex; i < this.entries.length; i++) {
      const entry = this.entries[i]!
      if (entry.new_sha === '') {
        // Deletion
        state.delete(entry.ref_name)
      } else {
        state.set(entry.ref_name, {
          ref_name: entry.ref_name,
          sha: entry.new_sha,
          version: entry.version,
        })
      }
    }
    return state
  }

  /**
   * Save the current replayState as a snapshot at the current version.
   * Future calls to replayState() will start from this snapshot.
   */
  checkpoint(): void {
    if (this.entries.length === 0) return
    // Compute full state without using snapshot (to get a clean checkpoint)
    const state = new Map<string, RefState>()
    for (const entry of this.entries) {
      if (entry.new_sha === '') {
        state.delete(entry.ref_name)
      } else {
        state.set(entry.ref_name, {
          ref_name: entry.ref_name,
          sha: entry.new_sha,
          version: entry.version,
        })
      }
    }
    this.latestSnapshot = {
      version: this.version,
      state,
    }
  }

  /**
   * Restore a snapshot from persisted storage.
   * After loading, replayState() will start from this snapshot version.
   */
  loadSnapshot(version: number, state: Map<string, RefState>): void {
    this.latestSnapshot = { version, state: new Map(state) }
  }

  /** Get the latest snapshot, if any. */
  getSnapshot(): { version: number; state: Map<string, RefState> } | undefined {
    return this.latestSnapshot
  }

  /**
   * Get the current SHA for a specific ref, or undefined if not present.
   */
  resolve(ref_name: string): string | undefined {
    const state = this.replayState()
    return state.get(ref_name)?.sha
  }

  /**
   * Flush current entries to a Parquet file on R2.
   * Returns the R2 key of the written file.
   */
  /** Get the bucket (may be null for temporary/in-memory logs). */
  getBucket(): RefLogBucket | null {
    return this.bucket
  }

  async flush(): Promise<string | null> {
    if (this.entries.length === 0) return null
    if (!this.bucket) {
      throw new Error('Cannot flush a RefLog with no bucket')
    }

    const buffer = parquetWriteBuffer({
      schema: REF_LOG_SCHEMA,
      columnData: [
        { name: 'version', data: this.entries.map(e => BigInt(e.version)) },
        { name: 'ref_name', data: this.entries.map(e => e.ref_name) },
        { name: 'old_sha', data: this.entries.map(e => e.old_sha) },
        { name: 'new_sha', data: this.entries.map(e => e.new_sha) },
        { name: 'timestamp', data: this.entries.map(e => BigInt(e.timestamp)) },
      ],
    })

    const key = `${this.prefix}/ref-log/${this.version}.parquet`
    await this.bucket.put(key, buffer)
    return key
  }

  /**
   * Load entries from an array (e.g., after reading back from storage).
   */
  loadEntries(entries: RefLogEntry[]): void {
    this.entries = [...entries]
    const maxVersion = entries.reduce((max, e) => Math.max(max, e.version), 0)
    this.nextVersion = maxVersion + 1
  }

  /**
   * Create a snapshot of the log at a given version.
   * Returns entries up to and including the specified version.
   */
  snapshot(atVersion: number): RefLogEntry[] {
    return this.entries.filter(e => e.version <= atVersion)
  }

  /**
   * Rollback entries from the given version onwards.
   * Used by PushTransaction to undo RefLog entries when SQLite transaction fails.
   *
   * @param fromVersion - The version to rollback from (inclusive). All entries
   *                      with version >= fromVersion will be removed.
   * @returns The number of entries removed.
   */
  rollback(fromVersion: number): number {
    const originalLength = this.entries.length
    this.entries = this.entries.filter(e => e.version < fromVersion)
    const removed = originalLength - this.entries.length

    // Reset nextVersion to continue from where we rolled back to
    if (this.entries.length > 0) {
      const maxVersion = this.entries.reduce((max, e) => Math.max(max, e.version), 0)
      this.nextVersion = maxVersion + 1
    } else {
      this.nextVersion = 1
    }

    // Invalidate snapshot if it's beyond the rollback point
    if (this.latestSnapshot !== undefined && this.latestSnapshot.version >= fromVersion) {
      // Cast through unknown to bypass private access check
      delete (this as unknown as { latestSnapshot?: { version: number; state: Map<string, RefState> } }).latestSnapshot
    }

    return removed
  }

  /**
   * Load transaction history from Parquet files stored in R2.
   *
   * Discovers all ref-log/*.parquet files, reads them, and populates
   * this RefLog instance with the entries. Files are read in version order.
   *
   * @param options - Load options (latestOnly, maxFiles)
   * @returns Number of entries loaded
   */
  async load(options: LoadOptions = {}): Promise<number> {
    if (!this.bucket) {
      throw new Error('Cannot load a RefLog with no bucket')
    }

    // List all log files
    const listResult = await this.bucket.list({ prefix: `${this.prefix}/ref-log/` })
    if (listResult.objects.length === 0) {
      return 0
    }

    // Sort by version number (extracted from filename)
    const sortedKeys = listResult.objects
      .map(obj => ({
        key: obj.key,
        version: parseInt(obj.key.match(/(\d+)\.parquet$/)?.[1] ?? '0', 10),
      }))
      .sort((a, b) => a.version - b.version)

    // Apply options
    let keysToLoad = sortedKeys
    if (options.latestOnly) {
      keysToLoad = sortedKeys.slice(-1)
    } else if (options.maxFiles !== undefined && options.maxFiles > 0) {
      keysToLoad = sortedKeys.slice(-options.maxFiles)
    }

    // Read each file and collect entries
    const allEntries: RefLogEntry[] = []

    for (const { key } of keysToLoad) {
      const obj = await this.bucket.get(key)
      if (!obj) continue

      const buffer = await obj.arrayBuffer()
      const rows = await parquetReadObjects({
        file: { byteLength: buffer.byteLength, slice: (s: number, e?: number) => buffer.slice(s, e) },
        columns: ['version', 'ref_name', 'old_sha', 'new_sha', 'timestamp'],
      }) as Array<{ version: bigint | number; ref_name: string; old_sha: string; new_sha: string; timestamp: bigint | number }>

      for (const row of rows) {
        allEntries.push({
          version: typeof row.version === 'bigint' ? Number(row.version) : row.version,
          ref_name: row.ref_name,
          old_sha: row.old_sha,
          new_sha: row.new_sha,
          timestamp: typeof row.timestamp === 'bigint' ? Number(row.timestamp) : row.timestamp,
        })
      }
    }

    // Sort by version and load
    allEntries.sort((a, b) => a.version - b.version)
    this.loadEntries(allEntries)

    return allEntries.length
  }

  /**
   * Get the history of a specific ref.
   * Returns all entries that modified this ref, in version order.
   */
  getRefHistory(ref_name: string): RefLogEntry[] {
    return this.entries.filter(e => e.ref_name === ref_name)
  }

  /**
   * Find the version at which a ref pointed to a specific SHA.
   * Returns undefined if the ref never pointed to that SHA.
   */
  findVersionBySha(ref_name: string, sha: string): number | undefined {
    for (const entry of this.entries) {
      if (entry.ref_name === ref_name && entry.new_sha === sha) {
        return entry.version
      }
    }
    return undefined
  }

  /**
   * Get the state of all refs at a specific point in time.
   * Returns the state as of the most recent entry before or at the given timestamp.
   */
  getStateAtTime(timestamp: number): Map<string, RefState> {
    const state = new Map<string, RefState>()

    for (const entry of this.entries) {
      if (entry.timestamp > timestamp) break

      if (entry.new_sha === '') {
        state.delete(entry.ref_name)
      } else {
        state.set(entry.ref_name, {
          ref_name: entry.ref_name,
          sha: entry.new_sha,
          version: entry.version,
        })
      }
    }

    return state
  }
}

// ============================================================================
// CommitTransactionMap Class
// ============================================================================

/**
 * Maps git commits to Delta transaction versions.
 *
 * This enables:
 * - Finding which transaction a commit was part of
 * - Finding all commits in a specific transaction
 * - Time travel to a specific commit's state
 *
 * The mapping is derived from RefLog entries where new_sha is a commit.
 */
export class CommitTransactionMap {
  private commitToVersion: Map<string, CommitTransaction[]> = new Map()
  private versionToCommits: Map<number, string[]> = new Map()

  constructor() {}

  /**
   * Build the mapping from a RefLog instance.
   * Extracts commit SHAs from ref updates (assumes new_sha is a commit).
   */
  buildFromRefLog(log: RefLog): void {
    this.commitToVersion.clear()
    this.versionToCommits.clear()

    for (const entry of log.getEntries()) {
      // Skip deletions
      if (entry.new_sha === '') continue

      const transaction: CommitTransaction = {
        commit_sha: entry.new_sha,
        version: entry.version,
        ref_name: entry.ref_name,
        timestamp: entry.timestamp,
      }

      // Add to commit -> version map
      const existing = this.commitToVersion.get(entry.new_sha) ?? []
      existing.push(transaction)
      this.commitToVersion.set(entry.new_sha, existing)

      // Add to version -> commits map
      const commits = this.versionToCommits.get(entry.version) ?? []
      if (!commits.includes(entry.new_sha)) {
        commits.push(entry.new_sha)
      }
      this.versionToCommits.set(entry.version, commits)
    }
  }

  /**
   * Get all transactions that reference a commit.
   * A commit may be referenced by multiple refs in different transactions.
   */
  getTransactionsForCommit(commit_sha: string): CommitTransaction[] {
    return this.commitToVersion.get(commit_sha) ?? []
  }

  /**
   * Get the first (earliest) transaction that includes a commit.
   * Returns undefined if the commit is not in any transaction.
   */
  getFirstTransactionForCommit(commit_sha: string): CommitTransaction | undefined {
    const transactions = this.commitToVersion.get(commit_sha)
    if (!transactions || transactions.length === 0) return undefined
    return transactions.reduce((min, t) => t.version < min.version ? t : min)
  }

  /**
   * Get all commits that were added in a specific transaction version.
   */
  getCommitsInVersion(version: number): string[] {
    return this.versionToCommits.get(version) ?? []
  }

  /**
   * Check if a commit exists in any transaction.
   */
  hasCommit(commit_sha: string): boolean {
    return this.commitToVersion.has(commit_sha)
  }

  /**
   * Get the total number of unique commits tracked.
   */
  get commitCount(): number {
    return this.commitToVersion.size
  }

  /**
   * Get the total number of versions tracked.
   */
  get versionCount(): number {
    return this.versionToCommits.size
  }
}
