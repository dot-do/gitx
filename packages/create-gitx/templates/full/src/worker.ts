/**
 * @fileoverview GitX Worker Entry Point (Full Template)
 *
 * This is a full-featured GitX worker that provides:
 * - Git repository hosting on Cloudflare Workers
 * - GitHub webhook integration
 * - Bearer token and API key authentication
 *
 * Routes:
 * - GET /health - Health check
 * - GET / - API info
 * - POST /webhooks/github - GitHub webhook handler
 * - /:namespace/* - Git operations for a namespace
 */

import { Hono } from 'hono'
import { bearerAuth } from 'hono/bearer-auth'

// Re-export GitRepoDOSQL from gitx.do for Durable Object binding
export { GitRepoDOSQL } from 'gitx.do/do'

// Environment interface
interface Env {
  // Durable Object namespace
  GITX: DurableObjectNamespace

  // R2 buckets
  R2: R2Bucket
  PACK_STORAGE: R2Bucket
  ANALYTICS_BUCKET?: R2Bucket

  // Secrets
  GITHUB_WEBHOOK_SECRET?: string
  AUTH_TOKEN?: string
  API_KEYS?: string
}

// Create Hono app
const app = new Hono<{ Bindings: Env }>()

// Authentication middleware (skip for health check and webhooks)
app.use('*', async (c, next) => {
  const path = c.req.path

  // Skip auth for health check and webhook endpoints
  if (path === '/health' || path === '/' || path.startsWith('/webhooks/')) {
    return next()
  }

  // Check if auth is configured
  const authToken = c.env.AUTH_TOKEN
  const apiKeys = c.env.API_KEYS

  if (!authToken && !apiKeys) {
    // No auth configured, allow all requests
    return next()
  }

  // Get authorization header
  const authHeader = c.req.header('Authorization')
  if (!authHeader) {
    return c.json({ error: 'Unauthorized' }, 401)
  }

  // Check Bearer token
  if (authToken && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7)
    if (token === authToken) {
      return next()
    }
  }

  // Check API keys (Basic auth with key as password)
  if (apiKeys && authHeader.startsWith('Basic ')) {
    const base64 = authHeader.slice(6)
    const decoded = atob(base64)
    const [, password] = decoded.split(':')
    const validKeys = apiKeys.split(',').map((k) => k.trim())
    if (password && validKeys.includes(password)) {
      return next()
    }
  }

  return c.json({ error: 'Unauthorized' }, 401)
})

// Health check
app.get('/health', (c) => {
  return c.json({
    status: 'ok',
    service: '{{PROJECT_NAME}}',
    timestamp: new Date().toISOString(),
  })
})

// API info
app.get('/', (c) => {
  return c.json({
    name: '{{PROJECT_NAME}}',
    version: '0.1.0',
    description: 'Git repository hosted on Cloudflare Workers',
    endpoints: {
      health: '/health',
      webhooks: '/webhooks/github',
      repo: '/:namespace/*',
    },
  })
})

// GitHub webhook handler
app.post('/webhooks/github', async (c) => {
  const secret = c.env.GITHUB_WEBHOOK_SECRET
  if (!secret) {
    return c.json({ error: 'Webhook secret not configured' }, 500)
  }

  // Get signature from header
  const signature = c.req.header('X-Hub-Signature-256')
  if (!signature) {
    return c.json({ error: 'Missing signature' }, 400)
  }

  // Verify signature
  const body = await c.req.text()
  const encoder = new TextEncoder()
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  )
  const signatureBytes = await crypto.subtle.sign('HMAC', key, encoder.encode(body))
  const expectedSignature = 'sha256=' + Array.from(new Uint8Array(signatureBytes))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')

  if (signature !== expectedSignature) {
    return c.json({ error: 'Invalid signature' }, 401)
  }

  // Parse webhook payload
  const payload = JSON.parse(body)
  const event = c.req.header('X-GitHub-Event')

  // Log the webhook (customize this for your needs)
  console.log(`Received GitHub webhook: ${event}`, {
    action: payload.action,
    repository: payload.repository?.full_name,
  })

  // Handle different events
  switch (event) {
    case 'push':
      // Handle push event
      console.log(`Push to ${payload.ref} by ${payload.pusher?.name}`)
      break

    case 'pull_request':
      // Handle PR event
      console.log(`PR #${payload.number}: ${payload.action}`)
      break

    default:
      // Log unknown events
      console.log(`Unhandled event: ${event}`)
  }

  return c.json({ received: true })
})

// Route to GitRepoDO by namespace
// Pattern: /:namespace/* - routes to a DO instance keyed by namespace
app.all('/:namespace/*', async (c) => {
  const namespace = c.req.param('namespace')
  const id = c.env.GITX.idFromName(namespace)
  const stub = c.env.GITX.get(id)

  // Strip the namespace prefix from the path
  const url = new URL(c.req.url)
  const encodedNamespace = encodeURIComponent(namespace)
  const newPath = url.pathname.replace(`/${encodedNamespace}`, '') || '/'
  const newUrl = new URL(newPath, url.origin)
  newUrl.search = url.search

  return stub.fetch(new Request(newUrl.toString(), c.req.raw))
})

export default app
