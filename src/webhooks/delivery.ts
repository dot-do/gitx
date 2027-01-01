/**
 * @fileoverview Webhook Delivery System
 *
 * Manages webhook subscriptions, payload construction, and delivery
 * with retry logic and HMAC-SHA256 signature generation.
 *
 * @module webhooks/delivery
 */

import type { DurableObjectStorage } from '../storage/types'
import type {
  WebhookEvent,
  WebhookEventType,
  PushEvent,
  CreateEvent,
  DeleteEvent,
  PullRequestEvent,
  WebhookRepository,
  WebhookUser,
} from './events'
import { createGitHubSignature } from './signature'
import { typedQuery, validateRow } from '../utils/sql-validate'

// ============================================================================
// Constants
// ============================================================================

const encoder = new TextEncoder()

/** Default timeout for webhook delivery in milliseconds */
const DEFAULT_TIMEOUT = 30000

/** Default maximum retry attempts */
const DEFAULT_MAX_RETRIES = 3

/** Default base delay for exponential backoff in milliseconds */
const DEFAULT_RETRY_DELAY = 1000

/** Default backoff multiplier */
const DEFAULT_BACKOFF_MULTIPLIER = 2

/** Maximum jitter for retry delays in milliseconds */
const MAX_JITTER = 1000

// ============================================================================
// SQL Row Types
// ============================================================================

/** Keys expected in webhook table rows */
const WEBHOOK_ROW_KEYS: string[] = ['id', 'url', 'secret', 'events', 'active', 'content_type', 'insecure_ssl', 'created_at', 'updated_at']

/** Type for webhook database row */
interface WebhookRow extends Record<string, unknown> {
  id: string
  url: string
  secret: string
  events: string
  active: number
  content_type: string
  insecure_ssl: number
  created_at: number
  updated_at: number
}

/** Keys expected in delivery table rows */
const DELIVERY_ROW_KEYS: string[] = ['id', 'webhook_id', 'event', 'payload', 'result', 'delivered_at']

/** Type for delivery database row */
interface DeliveryRow extends Record<string, unknown> {
  id: string
  webhook_id: string
  event: string
  payload: string
  result: string
  delivered_at: number
}

// ============================================================================
// Types
// ============================================================================

/**
 * Webhook subscription configuration stored in database.
 */
export interface WebhookSubscription {
  /** Unique webhook ID */
  id: string
  /** URL to deliver webhooks to */
  url: string
  /** Secret for HMAC-SHA256 signature generation */
  secret: string
  /** Events this webhook subscribes to */
  events: WebhookEventType[]
  /** Whether the webhook is active */
  active: boolean
  /** Content type for delivery */
  content_type: 'json' | 'form'
  /** Whether to allow insecure SSL (for testing) */
  insecure_ssl: boolean
  /** Creation timestamp */
  created_at: number
  /** Last update timestamp */
  updated_at: number
}

/**
 * Options for creating a webhook subscription.
 */
export interface CreateWebhookOptions {
  /** URL to deliver webhooks to */
  url: string
  /** Secret for HMAC-SHA256 signature generation */
  secret: string
  /** Events to subscribe to (default: ['push']) */
  events?: WebhookEventType[]
  /** Content type for delivery (default: 'json') */
  content_type?: 'json' | 'form'
  /** Whether to allow insecure SSL (default: false) */
  insecure_ssl?: boolean
}

/**
 * Webhook delivery result.
 */
export interface DeliveryResult {
  /** Whether delivery succeeded */
  success: boolean
  /** HTTP status code (if request completed) */
  status?: number
  /** Response body (truncated) */
  response?: string
  /** Error message (if failed) */
  error?: string
  /** Time taken for delivery in milliseconds */
  duration: number
  /** Number of attempts made */
  attempts: number
}

/**
 * Webhook delivery record for logging/debugging.
 */
export interface DeliveryRecord {
  /** Unique delivery ID */
  id: string
  /** Webhook ID */
  webhook_id: string
  /** Event type */
  event: WebhookEventType
  /** Payload sent (for debugging) */
  payload: string
  /** Delivery result */
  result: DeliveryResult
  /** Timestamp of delivery attempt */
  delivered_at: number
}

/**
 * Options for webhook delivery.
 */
export interface DeliveryOptions {
  /** Timeout in milliseconds */
  timeout?: number
  /** Maximum retry attempts */
  maxRetries?: number
  /** Base delay for exponential backoff */
  retryDelay?: number
  /** Backoff multiplier */
  backoffMultiplier?: number
  /** Custom fetch function (for testing) */
  fetch?: typeof fetch
}

/**
 * Retry configuration.
 */
export interface RetryConfig {
  attempts: number
  delay: number
  backoff: number
}

// ============================================================================
// WebhookDelivery Class
// ============================================================================

/**
 * Manages webhook subscriptions and delivery.
 *
 * @example
 * ```typescript
 * const delivery = new WebhookDelivery(storage)
 *
 * // Create a webhook subscription
 * const webhook = await delivery.createWebhook({
 *   url: 'https://example.com/webhook',
 *   secret: 'my-secret',
 *   events: ['push', 'pull_request']
 * })
 *
 * // Deliver an event
 * const result = await delivery.deliver('push', pushPayload)
 * ```
 */
export class WebhookDelivery {
  private storage: DurableObjectStorage
  private defaultOptions: DeliveryOptions

  constructor(storage: DurableObjectStorage, options?: DeliveryOptions) {
    this.storage = storage
    this.defaultOptions = {
      timeout: options?.timeout ?? DEFAULT_TIMEOUT,
      maxRetries: options?.maxRetries ?? DEFAULT_MAX_RETRIES,
      retryDelay: options?.retryDelay ?? DEFAULT_RETRY_DELAY,
      backoffMultiplier: options?.backoffMultiplier ?? DEFAULT_BACKOFF_MULTIPLIER,
      fetch: options?.fetch ?? fetch,
    }
  }

  // =========================================================================
  // Subscription Management
  // =========================================================================

  /**
   * Create a new webhook subscription.
   */
  async createWebhook(options: CreateWebhookOptions): Promise<WebhookSubscription> {
    const id = this.generateId()
    const now = Date.now()

    const webhook: WebhookSubscription = {
      id,
      url: options.url,
      secret: options.secret,
      events: options.events ?? ['push'],
      active: true,
      content_type: options.content_type ?? 'json',
      insecure_ssl: options.insecure_ssl ?? false,
      created_at: now,
      updated_at: now,
    }

    // Store in SQLite
    this.storage.sql.exec(
      `INSERT INTO webhooks (id, url, secret, events, active, content_type, insecure_ssl, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      webhook.id,
      webhook.url,
      webhook.secret,
      JSON.stringify(webhook.events),
      webhook.active ? 1 : 0,
      webhook.content_type,
      webhook.insecure_ssl ? 1 : 0,
      webhook.created_at,
      webhook.updated_at
    )

    return webhook
  }

  /**
   * Get a webhook by ID.
   */
  async getWebhook(id: string): Promise<WebhookSubscription | null> {
    const result = this.storage.sql.exec(
      'SELECT id, url, secret, events, active, content_type, insecure_ssl, created_at, updated_at FROM webhooks WHERE id = ?',
      id
    )

    const rows = typedQuery<WebhookRow>(result, validateRow(WEBHOOK_ROW_KEYS))
    if (rows.length === 0) {
      return null
    }

    return this.rowToWebhook(rows[0]!)
  }

  /**
   * List all webhooks.
   */
  async listWebhooks(): Promise<WebhookSubscription[]> {
    const result = this.storage.sql.exec('SELECT id, url, secret, events, active, content_type, insecure_ssl, created_at, updated_at FROM webhooks ORDER BY created_at DESC')
    const rows = typedQuery<WebhookRow>(result, validateRow(WEBHOOK_ROW_KEYS))

    return rows.map((row) => this.rowToWebhook(row))
  }

  /**
   * Update a webhook subscription.
   */
  async updateWebhook(
    id: string,
    updates: Partial<Omit<WebhookSubscription, 'id' | 'created_at'>>
  ): Promise<WebhookSubscription | null> {
    const existing = await this.getWebhook(id)
    if (!existing) {
      return null
    }

    const updated: WebhookSubscription = {
      ...existing,
      ...updates,
      id: existing.id,
      created_at: existing.created_at,
      updated_at: Date.now(),
    }

    this.storage.sql.exec(
      `UPDATE webhooks SET url = ?, secret = ?, events = ?, active = ?,
       content_type = ?, insecure_ssl = ?, updated_at = ? WHERE id = ?`,
      updated.url,
      updated.secret,
      JSON.stringify(updated.events),
      updated.active ? 1 : 0,
      updated.content_type,
      updated.insecure_ssl ? 1 : 0,
      updated.updated_at,
      updated.id
    )

    return updated
  }

  /**
   * Delete a webhook subscription.
   */
  async deleteWebhook(id: string): Promise<boolean> {
    // Check if webhook exists first
    const existing = await this.getWebhook(id)
    if (!existing) {
      return false
    }
    this.storage.sql.exec('DELETE FROM webhooks WHERE id = ?', id)
    return true
  }

  /**
   * Get webhooks subscribed to a specific event.
   */
  async getWebhooksForEvent(event: WebhookEventType): Promise<WebhookSubscription[]> {
    const webhooks = await this.listWebhooks()
    return webhooks.filter(
      (w) => w.active && (w.events.includes(event) || w.events.includes('*' as WebhookEventType))
    )
  }

  // =========================================================================
  // Delivery
  // =========================================================================

  /**
   * Deliver an event to all subscribed webhooks.
   */
  async deliver(
    event: WebhookEventType,
    payload: WebhookEvent,
    options?: DeliveryOptions
  ): Promise<Map<string, DeliveryResult>> {
    const webhooks = await this.getWebhooksForEvent(event)
    const results = new Map<string, DeliveryResult>()

    // Deliver to all webhooks in parallel
    const deliveryPromises = webhooks.map(async (webhook) => {
      const result = await this.deliverToWebhook(webhook, event, payload, options)
      results.set(webhook.id, result)
    })

    await Promise.all(deliveryPromises)

    return results
  }

  /**
   * Deliver an event to a specific webhook.
   */
  async deliverToWebhook(
    webhook: WebhookSubscription,
    event: WebhookEventType,
    payload: WebhookEvent,
    options?: DeliveryOptions
  ): Promise<DeliveryResult> {
    const opts = { ...this.defaultOptions, ...options }
    const fetchFn = opts.fetch ?? fetch
    const startTime = Date.now()
    let attempts = 0

    // Build the payload
    const deliveryId = this.generateId()
    const fullPayload = {
      ...payload,
      delivery_id: deliveryId,
      timestamp: new Date().toISOString(),
    }

    const body = JSON.stringify(fullPayload)

    // Build headers
    const headers = await this.buildHeaders(webhook, event, body, deliveryId)

    // Retry configuration
    const retryConfig: RetryConfig = {
      attempts: opts.maxRetries ?? DEFAULT_MAX_RETRIES,
      delay: opts.retryDelay ?? DEFAULT_RETRY_DELAY,
      backoff: opts.backoffMultiplier ?? DEFAULT_BACKOFF_MULTIPLIER,
    }

    const maxAttempts = retryConfig.attempts + 1
    let currentDelay = retryConfig.delay
    let lastError: Error | null = null
    let lastStatus: number | undefined

    for (attempts = 1; attempts <= maxAttempts; attempts++) {
      try {
        const response = await this.executeWithTimeout(
          fetchFn(webhook.url, {
            method: 'POST',
            headers,
            body: webhook.content_type === 'form' ? this.toFormData(fullPayload) : body,
          }),
          opts.timeout ?? DEFAULT_TIMEOUT
        )

        const responseText = await response.text().catch(() => '')
        const duration = Date.now() - startTime

        if (response.ok) {
          // Success - record and return
          await this.recordDelivery(webhook.id, event, body, {
            success: true,
            status: response.status,
            response: responseText.slice(0, 1000),
            duration,
            attempts,
          })

          return {
            success: true,
            status: response.status,
            response: responseText.slice(0, 1000),
            duration,
            attempts,
          }
        }

        // Failed - check if we should retry
        lastStatus = response.status
        lastError = new Error(`HTTP ${response.status}: ${responseText.slice(0, 200)}`)

        // Don't retry on 4xx client errors (except 429 Too Many Requests)
        if (response.status >= 400 && response.status < 500 && response.status !== 429) {
          break
        }
      } catch (error) {
        lastError = error instanceof Error ? error : new Error(String(error))
      }

      // Wait before retry (except on last attempt)
      if (attempts < maxAttempts) {
        await this.delay(currentDelay + Math.random() * MAX_JITTER)
        currentDelay *= retryConfig.backoff
      }
    }

    // All retries exhausted
    const duration = Date.now() - startTime
    const result: DeliveryResult = {
      success: false,
      error: lastError?.message ?? 'Unknown error',
      duration,
      attempts,
    }

    // Only include status if we got a response
    if (lastStatus !== undefined) {
      result.status = lastStatus
    }

    await this.recordDelivery(webhook.id, event, body, result)

    return result
  }

  /**
   * Test a webhook by sending a ping event.
   */
  async testWebhook(webhookId: string): Promise<DeliveryResult> {
    const webhook = await this.getWebhook(webhookId)
    if (!webhook) {
      return {
        success: false,
        error: 'Webhook not found',
        duration: 0,
        attempts: 0,
      }
    }

    const pingPayload: WebhookEvent = {
      event: 'ping',
      zen: 'Keep it logically awesome.',
      hook_id: parseInt(webhookId.slice(0, 8), 16) || 1,
      hook: {
        id: parseInt(webhookId.slice(0, 8), 16) || 1,
        type: 'Repository',
        name: 'web',
        active: true,
        events: webhook.events,
        config: {
          url: webhook.url,
          content_type: webhook.content_type,
          insecure_ssl: webhook.insecure_ssl ? '1' : '0',
        },
      },
      sender: {
        login: 'gitx',
      },
    }

    return this.deliverToWebhook(webhook, 'ping', pingPayload)
  }

  /**
   * Get recent delivery records for a webhook.
   */
  async getDeliveryHistory(webhookId: string, limit = 20): Promise<DeliveryRecord[]> {
    const result = this.storage.sql.exec(
      `SELECT id, webhook_id, event, payload, result, delivered_at FROM webhook_deliveries WHERE webhook_id = ?
       ORDER BY delivered_at DESC LIMIT ?`,
      webhookId,
      limit
    )

    const rows = typedQuery<DeliveryRow>(result, validateRow(DELIVERY_ROW_KEYS))

    return rows.map((r) => ({
      id: r.id,
      webhook_id: r.webhook_id,
      event: r.event as WebhookEventType,
      payload: r.payload,
      result: JSON.parse(r.result) as DeliveryResult,
      delivered_at: r.delivered_at,
    }))
  }

  // =========================================================================
  // Push Event Helpers
  // =========================================================================

  /**
   * Create and deliver a push event from receive-pack data.
   */
  async deliverPushEvent(params: {
    ref: string
    before: string
    after: string
    commits: Array<{
      sha: string
      message: string
      author: { name: string; email: string }
      timestamp: string
    }>
    repository: WebhookRepository
    pusher: WebhookUser
    forced?: boolean
  }): Promise<Map<string, DeliveryResult>> {
    const isZeroSha = (sha: string) => sha === '0'.repeat(40)

    const pushPayload: PushEvent = {
      event: 'push',
      ref: params.ref,
      before: params.before,
      after: params.after,
      created: isZeroSha(params.before),
      deleted: isZeroSha(params.after),
      forced: params.forced ?? false,
      base_ref: null,
      commits: params.commits.map((c) => ({
        id: c.sha,
        message: c.message,
        timestamp: c.timestamp,
        author: {
          name: c.author.name,
          email: c.author.email,
        },
        committer: {
          name: c.author.name,
          email: c.author.email,
        },
        added: [],
        removed: [],
        modified: [],
      })),
      head_commit: params.commits.length > 0
        ? {
            id: params.commits[params.commits.length - 1]!.sha,
            message: params.commits[params.commits.length - 1]!.message,
            timestamp: params.commits[params.commits.length - 1]!.timestamp,
            author: {
              name: params.commits[params.commits.length - 1]!.author.name,
              email: params.commits[params.commits.length - 1]!.author.email,
            },
            committer: {
              name: params.commits[params.commits.length - 1]!.author.name,
              email: params.commits[params.commits.length - 1]!.author.email,
            },
            added: [],
            removed: [],
            modified: [],
          }
        : null,
      repository: params.repository,
      pusher: params.pusher,
    }

    return this.deliver('push', pushPayload)
  }

  /**
   * Create and deliver a create event (branch/tag creation).
   */
  async deliverCreateEvent(params: {
    ref: string
    refType: 'branch' | 'tag'
    repository: WebhookRepository
    sender: WebhookUser
  }): Promise<Map<string, DeliveryResult>> {
    const createPayload: CreateEvent = {
      event: 'create',
      ref: params.ref,
      ref_type: params.refType,
      master_branch: params.repository.default_branch,
      description: null,
      pusher_type: 'user',
      repository: params.repository,
      sender: params.sender,
    }

    return this.deliver('create', createPayload)
  }

  /**
   * Create and deliver a delete event (branch/tag deletion).
   */
  async deliverDeleteEvent(params: {
    ref: string
    refType: 'branch' | 'tag'
    repository: WebhookRepository
    sender: WebhookUser
  }): Promise<Map<string, DeliveryResult>> {
    const deletePayload: DeleteEvent = {
      event: 'delete',
      ref: params.ref,
      ref_type: params.refType,
      pusher_type: 'user',
      repository: params.repository,
      sender: params.sender,
    }

    return this.deliver('delete', deletePayload)
  }

  /**
   * Create and deliver a pull request event.
   */
  async deliverPullRequestEvent(params: {
    action: PullRequestEvent['action']
    pullRequest: PullRequestEvent['pull_request']
    repository: WebhookRepository
    sender: WebhookUser
  }): Promise<Map<string, DeliveryResult>> {
    const prPayload: PullRequestEvent = {
      event: 'pull_request',
      action: params.action,
      number: params.pullRequest.number,
      pull_request: params.pullRequest,
      repository: params.repository,
      sender: params.sender,
    }

    return this.deliver('pull_request', prPayload)
  }

  // =========================================================================
  // Private Helpers
  // =========================================================================

  /**
   * Build HTTP headers for webhook delivery.
   */
  private async buildHeaders(
    webhook: WebhookSubscription,
    event: WebhookEventType,
    body: string,
    deliveryId: string
  ): Promise<Record<string, string>> {
    const headers: Record<string, string> = {
      'Content-Type': webhook.content_type === 'json' ? 'application/json' : 'application/x-www-form-urlencoded',
      'User-Agent': 'GitX-Webhook/1.0',
      'X-GitX-Event': event,
      'X-GitX-Delivery': deliveryId,
    }

    // Add HMAC-SHA256 signature
    if (webhook.secret) {
      const signature = await createGitHubSignature(body, webhook.secret)
      headers['X-Hub-Signature-256'] = signature
    }

    return headers
  }

  /**
   * Convert payload to form data (for content_type=form).
   */
  private toFormData(payload: unknown): string {
    return `payload=${encodeURIComponent(JSON.stringify(payload))}`
  }

  /**
   * Record a delivery attempt.
   */
  private async recordDelivery(
    webhookId: string,
    event: WebhookEventType,
    payload: string,
    result: DeliveryResult
  ): Promise<void> {
    const id = this.generateId()
    const now = Date.now()

    this.storage.sql.exec(
      `INSERT INTO webhook_deliveries (id, webhook_id, event, payload, result, delivered_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      id,
      webhookId,
      event,
      payload,
      JSON.stringify(result),
      now
    )

    // Clean up old delivery records (keep last 100 per webhook)
    this.storage.sql.exec(
      `DELETE FROM webhook_deliveries WHERE webhook_id = ? AND id NOT IN (
        SELECT id FROM webhook_deliveries WHERE webhook_id = ? ORDER BY delivered_at DESC LIMIT 100
      )`,
      webhookId,
      webhookId
    )
  }

  /**
   * Convert database row to WebhookSubscription.
   */
  private rowToWebhook(row: WebhookRow): WebhookSubscription {
    return {
      id: row.id,
      url: row.url,
      secret: row.secret,
      events: JSON.parse(row.events) as WebhookEventType[],
      active: row.active === 1,
      content_type: row.content_type as 'json' | 'form',
      insecure_ssl: row.insecure_ssl === 1,
      created_at: row.created_at,
      updated_at: row.updated_at,
    }
  }

  /**
   * Generate a unique ID.
   */
  private generateId(): string {
    const bytes = new Uint8Array(16)
    crypto.getRandomValues(bytes)
    return Array.from(bytes)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('')
  }

  /**
   * Execute with timeout.
   */
  private async executeWithTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
    return Promise.race([
      promise,
      new Promise<T>((_, reject) =>
        setTimeout(() => reject(new Error('Request timeout')), timeoutMs)
      ),
    ])
  }

  /**
   * Delay execution.
   */
  private delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms))
  }
}

// ============================================================================
// Schema SQL for Webhooks
// ============================================================================

/**
 * SQL schema for webhook tables.
 * Add this to your schema initialization.
 */
export const WEBHOOK_SCHEMA_SQL = `
-- Webhook subscriptions
CREATE TABLE IF NOT EXISTS webhooks (
  id TEXT PRIMARY KEY,
  url TEXT NOT NULL,
  secret TEXT NOT NULL,
  events TEXT NOT NULL DEFAULT '["push"]',
  active INTEGER NOT NULL DEFAULT 1,
  content_type TEXT NOT NULL DEFAULT 'json',
  insecure_ssl INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_webhooks_active ON webhooks(active);
CREATE INDEX IF NOT EXISTS idx_webhooks_created_at ON webhooks(created_at);

-- Webhook delivery log
CREATE TABLE IF NOT EXISTS webhook_deliveries (
  id TEXT PRIMARY KEY,
  webhook_id TEXT NOT NULL REFERENCES webhooks(id) ON DELETE CASCADE,
  event TEXT NOT NULL,
  payload TEXT NOT NULL,
  result TEXT NOT NULL,
  delivered_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_webhook_deliveries_webhook_id ON webhook_deliveries(webhook_id);
CREATE INDEX IF NOT EXISTS idx_webhook_deliveries_delivered_at ON webhook_deliveries(delivered_at);
`

/**
 * Initialize webhook schema.
 */
export function initializeWebhookSchema(storage: DurableObjectStorage): void {
  storage.sql.exec(WEBHOOK_SCHEMA_SQL)
}

// Suppress unused variable warning
void encoder
