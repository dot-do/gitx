/**
 * @fileoverview Webhook Module Exports
 *
 * Provides GitHub webhook handling and webhook delivery for GitX.
 *
 * @module webhooks
 */

// GitHub webhook handler (for receiving webhooks from GitHub)
export { GitHubWebhookHandler, createGitHubWebhookHandler } from './github'

// Signature utilities
export {
  verifyGitHubSignature,
  createGitHubSignature,
  timingSafeEqual,
  constantTimeEqual,
} from './signature'

// Webhook delivery system (for sending webhooks to subscribers)
export {
  WebhookDelivery,
  WEBHOOK_SCHEMA_SQL,
  initializeWebhookSchema,
} from './delivery'
export type {
  WebhookSubscription,
  CreateWebhookOptions,
  DeliveryResult,
  DeliveryRecord,
  DeliveryOptions,
  RetryConfig,
} from './delivery'

// Event types and payload builders
export {
  WEBHOOK_EVENT_TYPES,
  isWebhookEventType,
  buildPushPayload,
  buildCreatePayload,
  buildDeletePayload,
  buildPullRequestPayload,
  buildPingPayload,
} from './events'
export type {
  WebhookEventType,
  WebhookEvent,
  WebhookRepository,
  WebhookUser,
  WebhookCommit,
  WebhookPayloadBase,
  PushEvent,
  PullRequestEvent,
  PullRequest,
  PullRequestAction,
  CreateEvent,
  DeleteEvent,
  PingEvent,
  RepositoryEvent,
  RepositoryAction,
  RefType,
} from './events'

// GitHub webhook payload types (for receiving)
export type {
  // Payload types
  GitHubEventPayload,
  GitHubEventType,
  PushEventPayload,
  PingEventPayload,
  CreateEventPayload,
  DeleteEventPayload,
  // Common types
  GitHubUser,
  GitHubRepository,
  GitHubCommit,
  // Handler types
  WebhookHandlerResult,
  WebhookEnv,
} from './types'
