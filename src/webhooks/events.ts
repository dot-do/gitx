/**
 * @fileoverview Webhook Event Type Definitions
 *
 * Defines event types and payload schemas for GitX webhooks,
 * matching GitHub webhook format for compatibility.
 *
 * @module webhooks/events
 */

// ============================================================================
// Common Types
// ============================================================================

/**
 * Repository information in webhook payloads.
 */
export interface WebhookRepository {
  id: string
  name: string
  full_name: string
  owner: {
    login: string
    type: 'user' | 'organization'
  }
  private: boolean
  default_branch: string
  clone_url?: string
  html_url?: string
}

/**
 * User/actor information in webhook payloads.
 */
export interface WebhookUser {
  login: string
  id?: string
  name?: string
  email?: string
  avatar_url?: string
}

/**
 * Commit information in webhook payloads.
 */
export interface WebhookCommit {
  id: string
  tree_id?: string
  message: string
  timestamp: string
  author: {
    name: string
    email: string
    username?: string
  }
  committer: {
    name: string
    email: string
    username?: string
  }
  url?: string
  added: string[]
  removed: string[]
  modified: string[]
}

// ============================================================================
// Event Types
// ============================================================================

/**
 * Supported webhook event types.
 */
export type WebhookEventType =
  | 'push'
  | 'pull_request'
  | 'create'
  | 'delete'
  | 'ping'
  | 'repository'

/**
 * Set of valid webhook event types for runtime validation.
 */
export const WEBHOOK_EVENT_TYPES: ReadonlySet<WebhookEventType> = new Set<WebhookEventType>([
  'push',
  'pull_request',
  'create',
  'delete',
  'ping',
  'repository',
])

/**
 * Checks if a string is a valid WebhookEventType.
 */
export function isWebhookEventType(value: string): value is WebhookEventType {
  return WEBHOOK_EVENT_TYPES.has(value as WebhookEventType)
}

// ============================================================================
// Push Event
// ============================================================================

/**
 * Push event payload.
 * Sent when commits are pushed to a repository.
 *
 * @see https://docs.github.com/en/webhooks/webhook-events-and-payloads#push
 */
export interface PushEvent {
  /** Event type identifier */
  event: 'push'
  /** Full ref being pushed to (e.g., 'refs/heads/main') */
  ref: string
  /** SHA of the ref before the push */
  before: string
  /** SHA of the ref after the push */
  after: string
  /** True if the ref was created by this push */
  created: boolean
  /** True if the ref was deleted by this push */
  deleted: boolean
  /** True if this was a force push */
  forced: boolean
  /** Base ref for the push (usually null) */
  base_ref: string | null
  /** URL for comparing the changes */
  compare?: string
  /** Array of commits in this push */
  commits: WebhookCommit[]
  /** The most recent commit (head commit) */
  head_commit: WebhookCommit | null
  /** Repository information */
  repository: WebhookRepository
  /** User who triggered the push */
  pusher: WebhookUser
  /** User who sent the webhook (may differ from pusher) */
  sender?: WebhookUser
}

// ============================================================================
// Pull Request Event
// ============================================================================

/**
 * Pull request action types.
 */
export type PullRequestAction =
  | 'opened'
  | 'closed'
  | 'reopened'
  | 'synchronize'
  | 'edited'
  | 'labeled'
  | 'unlabeled'
  | 'assigned'
  | 'unassigned'
  | 'review_requested'
  | 'review_request_removed'
  | 'converted_to_draft'
  | 'ready_for_review'
  | 'merged'

/**
 * Pull request information.
 */
export interface PullRequest {
  id: string
  number: number
  state: 'open' | 'closed' | 'merged'
  title: string
  body: string | null
  user: WebhookUser
  head: {
    ref: string
    sha: string
    repo?: WebhookRepository
  }
  base: {
    ref: string
    sha: string
    repo?: WebhookRepository
  }
  merged: boolean
  merged_by?: WebhookUser
  merge_commit_sha?: string
  draft: boolean
  created_at: string
  updated_at: string
  closed_at?: string
  merged_at?: string
  html_url?: string
  diff_url?: string
  patch_url?: string
}

/**
 * Pull request event payload.
 * Sent when a pull request is opened, closed, merged, etc.
 *
 * @see https://docs.github.com/en/webhooks/webhook-events-and-payloads#pull_request
 */
export interface PullRequestEvent {
  /** Event type identifier */
  event: 'pull_request'
  /** Action that triggered the event */
  action: PullRequestAction
  /** Pull request number */
  number: number
  /** Pull request details */
  pull_request: PullRequest
  /** Repository information */
  repository: WebhookRepository
  /** User who triggered the event */
  sender: WebhookUser
}

// ============================================================================
// Create/Delete Events
// ============================================================================

/**
 * Ref type for create/delete events.
 */
export type RefType = 'branch' | 'tag'

/**
 * Create event payload.
 * Sent when a branch or tag is created.
 *
 * @see https://docs.github.com/en/webhooks/webhook-events-and-payloads#create
 */
export interface CreateEvent {
  /** Event type identifier */
  event: 'create'
  /** The ref name (without refs/heads/ or refs/tags/ prefix) */
  ref: string
  /** Type of ref created */
  ref_type: RefType
  /** Default branch of the repository */
  master_branch: string
  /** Repository description */
  description: string | null
  /** Type of pusher (user or deploy key) */
  pusher_type: string
  /** Repository information */
  repository: WebhookRepository
  /** User who triggered the event */
  sender: WebhookUser
}

/**
 * Delete event payload.
 * Sent when a branch or tag is deleted.
 *
 * @see https://docs.github.com/en/webhooks/webhook-events-and-payloads#delete
 */
export interface DeleteEvent {
  /** Event type identifier */
  event: 'delete'
  /** The ref name (without refs/heads/ or refs/tags/ prefix) */
  ref: string
  /** Type of ref deleted */
  ref_type: RefType
  /** Type of pusher (user or deploy key) */
  pusher_type: string
  /** Repository information */
  repository: WebhookRepository
  /** User who triggered the event */
  sender: WebhookUser
}

// ============================================================================
// Ping Event
// ============================================================================

/**
 * Ping event payload.
 * Sent when a webhook is first configured.
 *
 * @see https://docs.github.com/en/webhooks/webhook-events-and-payloads#ping
 */
export interface PingEvent {
  /** Event type identifier */
  event: 'ping'
  /** Random string of GitHub zen */
  zen: string
  /** Webhook ID */
  hook_id: number
  /** Hook configuration */
  hook: {
    id: number
    type: string
    name: string
    active: boolean
    events: string[]
    config: {
      url: string
      content_type: string
      insecure_ssl: string
    }
  }
  /** Repository information (optional for org webhooks) */
  repository?: WebhookRepository
  /** User who triggered the event */
  sender: WebhookUser
}

// ============================================================================
// Repository Event
// ============================================================================

/**
 * Repository action types.
 */
export type RepositoryAction =
  | 'created'
  | 'deleted'
  | 'archived'
  | 'unarchived'
  | 'publicized'
  | 'privatized'
  | 'renamed'
  | 'transferred'

/**
 * Repository event payload.
 * Sent when a repository is created, deleted, or modified.
 *
 * @see https://docs.github.com/en/webhooks/webhook-events-and-payloads#repository
 */
export interface RepositoryEvent {
  /** Event type identifier */
  event: 'repository'
  /** Action that triggered the event */
  action: RepositoryAction
  /** Repository information */
  repository: WebhookRepository
  /** User who triggered the event */
  sender: WebhookUser
}

// ============================================================================
// Union Types
// ============================================================================

/**
 * All webhook event payloads.
 */
export type WebhookEvent =
  | PushEvent
  | PullRequestEvent
  | CreateEvent
  | DeleteEvent
  | PingEvent
  | RepositoryEvent

/**
 * Base webhook payload structure (common fields).
 */
export interface WebhookPayloadBase {
  /** Unique delivery ID */
  delivery_id: string
  /** Event type */
  event: WebhookEventType
  /** Timestamp of event (ISO 8601) */
  timestamp: string
  /** Repository information */
  repository?: WebhookRepository
  /** User who triggered the event */
  sender?: WebhookUser
}

// ============================================================================
// Payload Builders
// ============================================================================

/**
 * Build a push event payload.
 */
export function buildPushPayload(params: {
  ref: string
  before: string
  after: string
  commits: WebhookCommit[]
  repository: WebhookRepository
  pusher: WebhookUser
  forced?: boolean
}): PushEvent {
  const isCreate = params.before === '0'.repeat(40)
  const isDelete = params.after === '0'.repeat(40)

  return {
    event: 'push',
    ref: params.ref,
    before: params.before,
    after: params.after,
    created: isCreate,
    deleted: isDelete,
    forced: params.forced ?? false,
    base_ref: null,
    commits: params.commits,
    head_commit: params.commits[params.commits.length - 1] ?? null,
    repository: params.repository,
    pusher: params.pusher,
  }
}

/**
 * Build a create event payload.
 */
export function buildCreatePayload(params: {
  ref: string
  refType: RefType
  repository: WebhookRepository
  sender: WebhookUser
}): CreateEvent {
  return {
    event: 'create',
    ref: params.ref,
    ref_type: params.refType,
    master_branch: params.repository.default_branch,
    description: null,
    pusher_type: 'user',
    repository: params.repository,
    sender: params.sender,
  }
}

/**
 * Build a delete event payload.
 */
export function buildDeletePayload(params: {
  ref: string
  refType: RefType
  repository: WebhookRepository
  sender: WebhookUser
}): DeleteEvent {
  return {
    event: 'delete',
    ref: params.ref,
    ref_type: params.refType,
    pusher_type: 'user',
    repository: params.repository,
    sender: params.sender,
  }
}

/**
 * Build a pull request event payload.
 */
export function buildPullRequestPayload(params: {
  action: PullRequestAction
  pullRequest: PullRequest
  repository: WebhookRepository
  sender: WebhookUser
}): PullRequestEvent {
  return {
    event: 'pull_request',
    action: params.action,
    number: params.pullRequest.number,
    pull_request: params.pullRequest,
    repository: params.repository,
    sender: params.sender,
  }
}

/**
 * Build a ping event payload.
 */
export function buildPingPayload(params: {
  hookId: number
  hookUrl: string
  events: string[]
  repository?: WebhookRepository
  sender: WebhookUser
}): PingEvent {
  // Array of zen messages (from GitHub)
  const zenMessages = [
    'Responsive is better than fast.',
    'It\'s not fully shipped until it\'s fast.',
    'Anything added dilutes everything else.',
    'Mind your words, they are important.',
    'Design for failure.',
    'Half measures are as bad as nothing at all.',
    'Encourage flow.',
    'Approachable is better than simple.',
    'Non-hierarchical is superior.',
    'A/B testing is paramount.',
    'Keep it logically awesome.',
    'Speak like a human.',
    'Avoid administrative distraction.',
  ]

  const result: PingEvent = {
    event: 'ping',
    zen: zenMessages[Math.floor(Math.random() * zenMessages.length)] ?? zenMessages[0] as string,
    hook_id: params.hookId,
    hook: {
      id: params.hookId,
      type: 'Repository',
      name: 'web',
      active: true,
      events: params.events,
      config: {
        url: params.hookUrl,
        content_type: 'json',
        insecure_ssl: '0',
      },
    },
    sender: params.sender,
  }

  // Only include repository if provided
  if (params.repository) {
    result.repository = params.repository
  }

  return result
}
