import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import express from 'express'
import request from 'supertest'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { errorMiddleware } from '../middleware/error.middleware.js'
import { notFoundMiddleware } from '../middleware/not-found.middleware.js'
import {
  createFrontendRouter,
  FRONTEND_DIST_DIR,
  isFrontendServed,
} from './frontend.routes.js'

let distDir: string

// A fake `vite build` output: an index.html and one hashed asset
beforeAll(async () => {
  distDir = await mkdtemp(path.join(tmpdir(), 'frontend-dist-'))
  await mkdir(path.join(distDir, 'assets'))
  await writeFile(path.join(distDir, 'index.html'), '<div id="root"></div>')
  await writeFile(path.join(distDir, 'assets', 'index-abc123.js'), 'run()')
  await writeFile(path.join(distDir, 'favicon.svg'), '<svg/>')
})

afterAll(async () => {
  await rm(distDir, { recursive: true, force: true })
})

// Same order as app.ts: API routes, then the frontend, then the JSON 404
function buildApp() {
  const app = express()
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok' })
  })
  app.use(createFrontendRouter(distDir))
  app.use(notFoundMiddleware)
  app.use(errorMiddleware)
  return app
}

// Tests for the production frontend router, which replaces a static file server
describe('frontend routes', () => {
  it('is only served in production', () => {
    expect(isFrontendServed('production')).toBe(true)
    expect(isFrontendServed('development')).toBe(false)
    expect(isFrontendServed('test')).toBe(false)
  })

  it('points to frontend/dist at the repository root', () => {
    expect(FRONTEND_DIST_DIR.split(path.sep).slice(-2)).toEqual([
      'frontend',
      'dist',
    ])
  })

  it('serves a hashed asset with a long-lived cache', async () => {
    const res = await request(buildApp()).get('/assets/index-abc123.js')

    expect(res.status).toBe(200)
    expect(res.text).toBe('run()')
    expect(res.headers['cache-control']).toContain('immutable')
  })

  it('answers 404 for a missing asset instead of the HTML page', async () => {
    const res = await request(buildApp()).get('/assets/missing.js')

    expect(res.status).toBe(404)
  })

  it('serves the other static files of the build', async () => {
    const res = await request(buildApp()).get('/favicon.svg')

    expect(res.status).toBe(200)
  })

  it.each(['/', '/roms/6f1c1f63-3a5e-4c6b-9a57-1f0d7a1b2c3d', '/review'])(
    'answers index.html for the page %s, uncached',
    async (page) => {
      const res = await request(buildApp()).get(page)

      expect(res.status).toBe(200)
      expect(res.text).toBe('<div id="root"></div>')
      expect(res.headers['cache-control']).toBe('no-cache')
    },
  )

  it('leaves the API alone, unknown API routes included', async () => {
    const health = await request(buildApp()).get('/api/health')
    const unknown = await request(buildApp()).get('/api/does-not-exist')

    expect(health.body).toEqual({ status: 'ok' })
    expect(unknown.status).toBe(404)
    expect(unknown.body.error.code).toBe('ROUTE_NOT_FOUND')
  })

  it('does not answer HTML to a non-GET request', async () => {
    const res = await request(buildApp()).post('/review')

    expect(res.status).toBe(404)
    expect(res.body.error.code).toBe('ROUTE_NOT_FOUND')
  })
})
