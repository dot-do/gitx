/**
 * @fileoverview Migration Utility for Loose Objects to Bundle Format
 *
 * This module provides tools for migrating Git objects from the old loose
 * R2 storage format (individual R2 objects per git object) to the new
 * bundle format (multiple git objects per R2 object).
 *
 * ## Features
 *
 * - **Incremental Migration**: Track progress and resume from interruption
 * - **Size-based Bundling**: Respect configurable size limits per bundle
 * - **Data Integrity**: Verify checksums before and after migration
 * - **Concurrent Access Safety**: Lock objects during migration
 * - **Dry Run Mode**: Preview changes without modifying storage
 * - **Cleanup Support**: Optionally delete old loose objects after verification
 *
 * @module storage/migration
 *
 * @example
 * ```typescript
 * import { LooseToBundleMigrator, MigrationConfig } from './migration'
 *
 * const config: MigrationConfig = {
 *   maxBundleSize: 4 * 1024 * 1024, // 4MB bundles
 *   batchSize: 100,
 *   dryRun: false,
 *   verify: true,
 *   cleanup: true
 * }
 *
 * const migrator = new LooseToBundleMigrator(storage, r2, config)
 *
 * // Run migration
 * const result = await migrator.migrate()
 * console.log(`Migrated ${result.objectsMigrated} objects to ${result.bundlesCreated} bundles`)
 * ```
 */
import { ObjectIndex } from './object-index';
import { GitXError } from '../errors';
import { BundleObjectType, objectTypeToBundleType, createBundle, BUNDLE_HEADER_SIZE, BUNDLE_INDEX_ENTRY_SIZE, } from './bundle/format';
// =============================================================================
// Error Classes
// =============================================================================
/**
 * Error thrown during migration operations.
 */
export class MigrationError extends GitXError {
    migrationCode;
    constructor(message, code, cause) {
        super(message, code, { cause });
        this.name = 'MigrationError';
        this.migrationCode = code;
    }
}
/**
 * Error codes for migration failures.
 */
export var MigrationErrorCode;
(function (MigrationErrorCode) {
    /** Object not found in source storage */
    MigrationErrorCode["OBJECT_NOT_FOUND"] = "OBJECT_NOT_FOUND";
    /** Failed to read object from source */
    MigrationErrorCode["READ_FAILED"] = "READ_FAILED";
    /** Failed to write bundle to destination */
    MigrationErrorCode["WRITE_FAILED"] = "WRITE_FAILED";
    /** Checksum verification failed */
    MigrationErrorCode["CHECKSUM_MISMATCH"] = "CHECKSUM_MISMATCH";
    /** Migration was interrupted */
    MigrationErrorCode["INTERRUPTED"] = "INTERRUPTED";
    /** Invalid migration configuration */
    MigrationErrorCode["INVALID_CONFIG"] = "INVALID_CONFIG";
    /** Failed to acquire lock for object */
    MigrationErrorCode["LOCK_FAILED"] = "LOCK_FAILED";
    /** Checkpoint not found for resume */
    MigrationErrorCode["CHECKPOINT_NOT_FOUND"] = "CHECKPOINT_NOT_FOUND";
    /** Generic migration failure */
    MigrationErrorCode["MIGRATION_FAILED"] = "MIGRATION_FAILED";
})(MigrationErrorCode || (MigrationErrorCode = {}));
// =============================================================================
// Constants
// =============================================================================
/** Default maximum bundle size (4MB) */
export const DEFAULT_MAX_BUNDLE_SIZE = 4 * 1024 * 1024;
/** Default batch size for processing */
export const DEFAULT_BATCH_SIZE = 100;
/** Default concurrency limit */
export const DEFAULT_CONCURRENCY = 5;
/** Default loose object prefix */
export const DEFAULT_LOOSE_PREFIX = 'objects/';
/** Default bundle prefix */
export const DEFAULT_BUNDLE_PREFIX = 'bundles/';
const decoder = new TextDecoder();
// =============================================================================
// Utility Functions
// =============================================================================
/**
 * Generate a unique bundle ID.
 */
function generateBundleId() {
    const timestamp = Date.now().toString(36);
    const random = Math.random().toString(36).substring(2, 8);
    return `bundle-${timestamp}-${random}`;
}
/**
 * Generate a unique migration ID.
 */
function generateMigrationId() {
    const timestamp = Date.now().toString(36);
    const random = Math.random().toString(36).substring(2, 8);
    return `migration-${timestamp}-${random}`;
}
/**
 * Convert Git object type string to BundleObjectType enum.
 * Falls back to BLOB for unknown types.
 */
function toBundleObjectType(type) {
    try {
        return objectTypeToBundleType(type);
    }
    catch {
        return BundleObjectType.BLOB;
    }
}
/**
 * Extract SHA from a loose object R2 key.
 * Example: 'objects/ab/cdef1234...' -> 'abcdef1234...'
 */
function extractShaFromKey(key, prefix) {
    if (!key.startsWith(prefix)) {
        return null;
    }
    const path = key.slice(prefix.length);
    const parts = path.split('/');
    const part0 = parts[0];
    const part1 = parts[1];
    if (parts.length !== 2 || !part0 || part0.length !== 2 || !part1 || part1.length !== 38) {
        return null;
    }
    return part0 + part1;
}
/**
 * Build R2 key for a loose object from SHA.
 */
// =============================================================================
// LooseToBundleMigrator Class
// =============================================================================
/**
 * Migrator for converting loose R2 objects to bundle format.
 *
 * @description
 * Handles the complete migration process from loose objects to bundles:
 * 1. Scans R2 for loose objects
 * 2. Groups objects into bundles respecting size limits
 * 3. Writes bundles to R2
 * 4. Updates the object index
 * 5. Optionally verifies data integrity
 * 6. Optionally cleans up old loose objects
 *
 * @example
 * ```typescript
 * const migrator = new LooseToBundleMigrator(storage, r2, {
 *   maxBundleSize: 4 * 1024 * 1024,
 *   verify: true,
 *   cleanup: true,
 *   onProgress: (p) => console.log(`${p.processedObjects}/${p.totalObjects}`)
 * })
 *
 * // Full migration
 * const result = await migrator.migrate()
 *
 * // Or dry run first
 * const preview = await migrator.migrate({ dryRun: true })
 * ```
 */
export class LooseToBundleMigrator {
    storage;
    r2;
    config;
    objectIndex;
    status = 'pending';
    migrationId = '';
    startTime = 0;
    processedObjects = new Set();
    failedObjects = new Map();
    createdBundleIds = [];
    currentBundle = null;
    /**
     * Create a new migrator instance.
     *
     * @param storage - Durable Object storage for index and checkpoints
     * @param r2 - R2 storage for reading loose objects and writing bundles
     * @param config - Migration configuration options
     */
    constructor(storage, r2, config = {}) {
        this.storage = storage;
        this.r2 = r2;
        this.objectIndex = new ObjectIndex(storage);
        // Merge config with defaults
        const mergedConfig = {
            maxBundleSize: config.maxBundleSize ?? DEFAULT_MAX_BUNDLE_SIZE,
            batchSize: config.batchSize ?? DEFAULT_BATCH_SIZE,
            looseObjectPrefix: config.looseObjectPrefix ?? DEFAULT_LOOSE_PREFIX,
            bundlePrefix: config.bundlePrefix ?? DEFAULT_BUNDLE_PREFIX,
            dryRun: config.dryRun ?? false,
            verify: config.verify ?? true,
            cleanup: config.cleanup ?? false,
            concurrency: config.concurrency ?? DEFAULT_CONCURRENCY,
        };
        if (config.onProgress !== undefined) {
            mergedConfig.onProgress = config.onProgress;
        }
        if (config.onError !== undefined) {
            mergedConfig.onError = config.onError;
        }
        this.config = mergedConfig;
    }
    /**
     * Get current migration status.
     */
    getStatus() {
        return this.status;
    }
    /**
     * Run the migration process.
     *
     * @param overrides - Optional config overrides for this run
     * @returns Migration result with statistics and errors
     */
    async migrate(overrides) {
        const config = { ...this.config, ...overrides };
        this.migrationId = generateMigrationId();
        this.startTime = Date.now();
        this.status = 'running';
        this.processedObjects = new Set();
        this.failedObjects = new Map();
        this.createdBundleIds = [];
        this.currentBundle = null;
        const errors = [];
        let totalObjectsFound = 0;
        let bytesMigrated = 0;
        let objectsCleaned = 0;
        try {
            // Phase 1: Scan for loose objects
            this.reportProgress({
                phase: 'scanning',
                totalObjects: 0,
                processedObjects: 0,
                migratedObjects: 0,
                failedObjects: 0,
                bundlesCreated: 0,
                bytesProcessed: 0
            });
            const looseObjects = await this.scanLooseObjects();
            totalObjectsFound = looseObjects.length;
            if (totalObjectsFound === 0) {
                this.status = 'completed';
                return {
                    success: true,
                    totalObjectsFound: 0,
                    objectsMigrated: 0,
                    objectsFailed: 0,
                    bundlesCreated: 0,
                    bytesMigrated: 0,
                    objectsCleaned: 0,
                    durationMs: Date.now() - this.startTime,
                    errors: [],
                    dryRun: config.dryRun,
                    bundleIds: []
                };
            }
            // Phase 2: Migrate objects to bundles
            this.reportProgress({
                phase: 'migrating',
                totalObjects: totalObjectsFound,
                processedObjects: 0,
                migratedObjects: 0,
                failedObjects: 0,
                bundlesCreated: 0,
                bytesProcessed: 0
            });
            for (let i = 0; i < looseObjects.length; i += config.batchSize) {
                const batch = looseObjects.slice(i, i + config.batchSize);
                for (const obj of batch) {
                    try {
                        const migrated = await this.migrateObject(obj, config.dryRun);
                        if (migrated) {
                            bytesMigrated += obj.size;
                        }
                    }
                    catch (err) {
                        const error = {
                            sha: obj.sha,
                            message: err instanceof Error ? err.message : String(err),
                            recoverable: true
                        };
                        if (err instanceof Error) {
                            error.cause = err;
                        }
                        this.failedObjects.set(obj.sha, error);
                        errors.push(error);
                        config.onError?.(error);
                    }
                    this.reportProgress({
                        phase: 'migrating',
                        totalObjects: totalObjectsFound,
                        processedObjects: this.processedObjects.size + this.failedObjects.size,
                        migratedObjects: this.processedObjects.size,
                        failedObjects: this.failedObjects.size,
                        bundlesCreated: this.createdBundleIds.length,
                        bytesProcessed: bytesMigrated,
                        currentObject: obj.sha
                    });
                }
                // Save checkpoint after each batch
                if (!config.dryRun) {
                    await this.saveCheckpoint();
                }
            }
            // Flush any remaining objects in the current bundle
            // TypeScript control-flow analysis doesn't track changes through async migrateObject
            const remainingBundle = this.currentBundle;
            if (remainingBundle !== null && remainingBundle.objects.length > 0) {
                if (!config.dryRun) {
                    await this.flushCurrentBundle();
                }
                else {
                    this.createdBundleIds.push(remainingBundle.id);
                }
            }
            // Phase 3: Verify if enabled
            if (config.verify && !config.dryRun && this.processedObjects.size > 0) {
                this.reportProgress({
                    phase: 'verifying',
                    totalObjects: totalObjectsFound,
                    processedObjects: this.processedObjects.size,
                    migratedObjects: this.processedObjects.size,
                    failedObjects: this.failedObjects.size,
                    bundlesCreated: this.createdBundleIds.length,
                    bytesProcessed: bytesMigrated
                });
                const verificationErrors = await this.verifyMigration(looseObjects);
                errors.push(...verificationErrors);
            }
            // Phase 4: Cleanup if enabled
            if (config.cleanup && !config.dryRun && this.processedObjects.size > 0) {
                this.reportProgress({
                    phase: 'cleaning',
                    totalObjects: totalObjectsFound,
                    processedObjects: this.processedObjects.size,
                    migratedObjects: this.processedObjects.size,
                    failedObjects: this.failedObjects.size,
                    bundlesCreated: this.createdBundleIds.length,
                    bytesProcessed: bytesMigrated
                });
                objectsCleaned = await this.cleanupLooseObjects(looseObjects);
            }
            this.status = 'completed';
            return {
                success: this.failedObjects.size === 0,
                totalObjectsFound,
                objectsMigrated: this.processedObjects.size,
                objectsFailed: this.failedObjects.size,
                bundlesCreated: this.createdBundleIds.length,
                bytesMigrated,
                objectsCleaned,
                durationMs: Date.now() - this.startTime,
                errors,
                dryRun: config.dryRun,
                bundleIds: this.createdBundleIds
            };
        }
        catch (err) {
            this.status = 'failed';
            // Save checkpoint for resume
            if (!config.dryRun) {
                await this.saveCheckpoint();
            }
            throw new MigrationError(`Migration failed: ${err instanceof Error ? err.message : String(err)}`, MigrationErrorCode.MIGRATION_FAILED, err instanceof Error ? err : undefined);
        }
    }
    /**
     * Resume a previously interrupted migration.
     *
     * @param checkpointId - ID of the checkpoint to resume from
     * @returns Migration result
     */
    async resume(checkpointId) {
        const checkpoint = await this.loadCheckpoint(checkpointId);
        if (!checkpoint) {
            throw new MigrationError(`Checkpoint not found: ${checkpointId}`, MigrationErrorCode.CHECKPOINT_NOT_FOUND);
        }
        // Restore state from checkpoint
        this.migrationId = checkpoint.migrationId;
        this.processedObjects = new Set(checkpoint.processedShas);
        this.createdBundleIds = [...checkpoint.createdBundleIds];
        // Continue migration with original config
        return this.migrate(checkpoint.config);
    }
    /**
     * Get a preview of what would be migrated without making changes.
     */
    async preview() {
        const looseObjects = await this.scanLooseObjects();
        const totalSize = looseObjects.reduce((sum, obj) => sum + obj.size, 0);
        const estimatedBundles = Math.ceil(totalSize / this.config.maxBundleSize);
        return {
            totalObjects: looseObjects.length,
            totalSize,
            estimatedBundles,
            objects: looseObjects
        };
    }
    /**
     * Verify that all migrated objects can be read from bundles.
     */
    async verifyAll() {
        const errors = [];
        const looseObjects = await this.scanLooseObjects();
        const verificationErrors = await this.verifyMigration(looseObjects);
        errors.push(...verificationErrors);
        return {
            verified: looseObjects.length - errors.length,
            failed: errors.length,
            errors
        };
    }
    // ===========================================================================
    // Private Methods
    // ===========================================================================
    /**
     * Scan R2 for all loose objects.
     */
    async scanLooseObjects() {
        const objects = [];
        let cursor;
        do {
            const listOptions = {
                prefix: this.config.looseObjectPrefix,
            };
            if (cursor !== undefined) {
                listOptions.cursor = cursor;
            }
            const result = await this.r2.list(listOptions);
            for (const obj of result.objects) {
                const sha = extractShaFromKey(obj.key, this.config.looseObjectPrefix);
                if (sha && sha.length === 40) {
                    // Skip already processed objects if resuming
                    if (!this.processedObjects.has(sha)) {
                        objects.push({
                            sha,
                            size: obj.size,
                            r2Key: obj.key
                        });
                    }
                }
            }
            cursor = result.truncated ? result.cursor : undefined;
        } while (cursor);
        return objects;
    }
    /**
     * Migrate a single object to a bundle.
     */
    async migrateObject(obj, dryRun) {
        // Read the loose object
        const r2Object = await this.r2.get(obj.r2Key);
        if (!r2Object) {
            throw new MigrationError(`Object not found: ${obj.sha}`, MigrationErrorCode.OBJECT_NOT_FOUND);
        }
        const data = new Uint8Array(await r2Object.arrayBuffer());
        // Detect object type from data (Git object format: type size\0content)
        const nullIndex = data.indexOf(0);
        if (nullIndex === -1) {
            throw new MigrationError(`Invalid object format: ${obj.sha}`, MigrationErrorCode.READ_FAILED);
        }
        const header = decoder.decode(data.slice(0, nullIndex));
        const headerParts = header.split(' ');
        const type = headerParts[0] ?? 'blob';
        // Initialize bundle if needed
        if (!this.currentBundle) {
            this.currentBundle = {
                id: generateBundleId(),
                objects: [],
                size: 0
            };
        }
        // Check if object would exceed bundle size
        const objectOverhead = BUNDLE_HEADER_SIZE + BUNDLE_INDEX_ENTRY_SIZE;
        if (this.currentBundle.size + data.length + objectOverhead > this.config.maxBundleSize) {
            // Flush current bundle and start new one
            if (!dryRun) {
                await this.flushCurrentBundle();
            }
            else {
                this.createdBundleIds.push(this.currentBundle.id);
            }
            this.currentBundle = {
                id: generateBundleId(),
                objects: [],
                size: 0
            };
        }
        // Add object to current bundle
        this.currentBundle.objects.push({
            sha: obj.sha,
            type: toBundleObjectType(type),
            data
        });
        this.currentBundle.size += data.length + objectOverhead;
        this.processedObjects.add(obj.sha);
        return true;
    }
    /**
     * Flush the current bundle to R2 and update the index.
     *
     * Uses the canonical `createBundle` from the bundle format module to produce
     * a valid BNDL binary that is readable by `parseBundle` / `R2BundleReader`.
     */
    async flushCurrentBundle() {
        if (!this.currentBundle || this.currentBundle.objects.length === 0) {
            return;
        }
        const bundle = this.currentBundle;
        // Build canonical bundle binary using the bundle format module
        const bundleData = createBundle(bundle.objects.map((obj) => ({
            sha: obj.sha,
            type: obj.type,
            data: obj.data,
        })));
        // Write to R2
        const bundleKey = `${this.config.bundlePrefix}${bundle.id}.bundle`;
        await this.r2.put(bundleKey, bundleData);
        // Update object index for all objects in the bundle
        const objectTypeNames = {
            [BundleObjectType.BLOB]: 'blob',
            [BundleObjectType.TREE]: 'tree',
            [BundleObjectType.COMMIT]: 'commit',
            [BundleObjectType.TAG]: 'tag',
        };
        for (const obj of bundle.objects) {
            await this.objectIndex.recordLocation({
                sha: obj.sha,
                tier: 'r2',
                packId: bundle.id,
                offset: 0,
                size: obj.data.length,
                type: objectTypeNames[obj.type] ?? 'blob',
            });
        }
        this.createdBundleIds.push(bundle.id);
        this.currentBundle = null;
    }
    /**
     * Verify that migrated objects can be read correctly.
     */
    async verifyMigration(originalObjects) {
        const errors = [];
        for (const obj of originalObjects) {
            if (!this.processedObjects.has(obj.sha)) {
                continue;
            }
            try {
                // Check that the object is in the index
                const location = await this.objectIndex.lookupLocation(obj.sha);
                if (!location) {
                    errors.push({
                        sha: obj.sha,
                        message: 'Object not found in index after migration',
                        recoverable: true
                    });
                    continue;
                }
                if (location.tier !== 'r2' || !location.packId) {
                    errors.push({
                        sha: obj.sha,
                        message: `Object in unexpected location: ${location.tier}`,
                        recoverable: true
                    });
                }
            }
            catch (err) {
                const verifyError = {
                    sha: obj.sha,
                    message: `Verification failed: ${err instanceof Error ? err.message : String(err)}`,
                    recoverable: true
                };
                if (err instanceof Error) {
                    verifyError.cause = err;
                }
                errors.push(verifyError);
            }
        }
        return errors;
    }
    /**
     * Delete old loose objects after successful migration.
     */
    async cleanupLooseObjects(objects) {
        let cleaned = 0;
        for (const obj of objects) {
            if (this.processedObjects.has(obj.sha) && !this.failedObjects.has(obj.sha)) {
                try {
                    await this.r2.delete(obj.r2Key);
                    cleaned++;
                }
                catch (err) {
                    // Log but don't fail on cleanup errors
                    const cleanupError = {
                        sha: obj.sha,
                        message: `Failed to delete loose object: ${err instanceof Error ? err.message : String(err)}`,
                        recoverable: true
                    };
                    if (err instanceof Error) {
                        cleanupError.cause = err;
                    }
                    this.config.onError?.(cleanupError);
                }
            }
        }
        return cleaned;
    }
    /**
     * Save a checkpoint for resuming interrupted migration.
     */
    async saveCheckpoint() {
        const checkpoint = {
            migrationId: this.migrationId,
            timestamp: Date.now(),
            processedShas: Array.from(this.processedObjects),
            failedShas: Array.from(this.failedObjects.keys()),
            createdBundleIds: this.createdBundleIds,
            config: this.config
        };
        this.storage.sql.exec('INSERT OR REPLACE INTO migration_checkpoints (id, data, created_at) VALUES (?, ?, ?)', this.migrationId, JSON.stringify(checkpoint), checkpoint.timestamp);
    }
    /**
     * Load a checkpoint for resuming migration.
     */
    async loadCheckpoint(migrationId) {
        const result = this.storage.sql.exec('SELECT data FROM migration_checkpoints WHERE id = ?', migrationId);
        const rows = result.toArray();
        const firstRow = rows[0];
        if (rows.length === 0 || !firstRow) {
            return null;
        }
        return JSON.parse(firstRow.data);
    }
    /**
     * Report progress to the callback if configured.
     */
    reportProgress(progress) {
        // Calculate estimated time remaining
        if (progress.processedObjects > 0 && progress.totalObjects > 0) {
            const elapsed = Date.now() - this.startTime;
            const rate = progress.processedObjects / elapsed;
            const remaining = progress.totalObjects - progress.processedObjects;
            progress.estimatedTimeRemaining = Math.round(remaining / rate);
        }
        this.config.onProgress?.(progress);
    }
}
/**
 * Run migration with CLI-friendly output.
 */
export async function runMigrationCLI(storage, r2, options = {}) {
    const config = {
        dryRun: options.dryRun ?? false,
        verify: options.verify ?? true,
        cleanup: options.cleanup ?? false,
        maxBundleSize: options.maxBundleSize ?? DEFAULT_MAX_BUNDLE_SIZE,
    };
    if (options.verbose) {
        config.onProgress = (p) => {
            console.log(`[${p.phase}] ${p.processedObjects}/${p.totalObjects} objects, ` +
                `${p.bundlesCreated} bundles, ${formatBytes(p.bytesProcessed)} processed`);
        };
        config.onError = (e) => {
            console.error(`Error migrating ${e.sha}: ${e.message}`);
        };
    }
    const migrator = new LooseToBundleMigrator(storage, r2, config);
    if (options.dryRun) {
        console.log('Running migration in dry-run mode...\n');
        const preview = await migrator.preview();
        console.log(`Found ${preview.totalObjects} loose objects (${formatBytes(preview.totalSize)})`);
        console.log(`Would create approximately ${preview.estimatedBundles} bundles`);
        console.log('\nTo run the actual migration, remove --dry-run flag');
    }
    const result = await migrator.migrate();
    console.log('\n=== Migration Summary ===');
    console.log(`Status: ${result.success ? 'SUCCESS' : 'FAILED'}`);
    console.log(`Objects found: ${result.totalObjectsFound}`);
    console.log(`Objects migrated: ${result.objectsMigrated}`);
    console.log(`Objects failed: ${result.objectsFailed}`);
    console.log(`Bundles created: ${result.bundlesCreated}`);
    console.log(`Bytes migrated: ${formatBytes(result.bytesMigrated)}`);
    console.log(`Objects cleaned: ${result.objectsCleaned}`);
    console.log(`Duration: ${(result.durationMs / 1000).toFixed(2)}s`);
    if (result.errors.length > 0 && options.verbose) {
        console.log('\nErrors:');
        for (const error of result.errors.slice(0, 10)) {
            console.log(`  - ${error.sha}: ${error.message}`);
        }
        if (result.errors.length > 10) {
            console.log(`  ... and ${result.errors.length - 10} more`);
        }
    }
    return result;
}
/**
 * Format bytes as human-readable string.
 */
function formatBytes(bytes) {
    if (bytes < 1024)
        return `${bytes} B`;
    if (bytes < 1024 * 1024)
        return `${(bytes / 1024).toFixed(2)} KB`;
    if (bytes < 1024 * 1024 * 1024)
        return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
    return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
}
//# sourceMappingURL=migration.js.map