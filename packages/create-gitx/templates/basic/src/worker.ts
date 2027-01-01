/**
 * @fileoverview GitX Worker Entry Point
 *
 * This is a minimal GitX worker that provides Git repository hosting
 * on Cloudflare Workers using Durable Objects for state management.
 *
 * Routes:
 * - GET /health - Health check
 * - GET / - API info
 * - /:namespace/* - Git operations for a namespace
 */

import { Hono } from 'hono'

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
}

// Create Hono app
const app = new Hono<{ Bindings: Env }>()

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
      repo: '/:namespace/*',
    },
  })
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
