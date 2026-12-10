import path from 'node:path'
import express, { Router } from 'express'
import type { env } from '../env.js'

// Where `vite build` writes the frontend: frontend/dist, next to backend/ in
// the repository as in the production image (/app/frontend/dist)
export const FRONTEND_DIST_DIR = path.resolve(
  import.meta.dirname,
  '../../../frontend/dist',
)

// In development Vite serves the frontend itself (port 5173) and proxies /api
export function isFrontendServed(nodeEnv: (typeof env)['NODE_ENV']): boolean {
  return nodeEnv === 'production'
}

/**
 * Serves the built frontend from the backend, so production needs no Nginx
 * (CONVENTIONS.md, Infrastructure) and the API is reached on the same origin.
 * Any other GET outside /api answers index.html: React Router resolves the
 * path (/roms/:id, /review...) in the browser.
 */
export function createFrontendRouter(distDir: string = FRONTEND_DIST_DIR) {
  const router = Router()

  // Hashed file names change on every build, so they can be cached for good
  router.use(
    '/assets',
    express.static(path.join(distDir, 'assets'), {
      immutable: true,
      maxAge: '1y',
    }),
  )
  router.use(express.static(distDir, { index: false }))

  router.use((req, res, next) => {
    const isPageRequest = req.method === 'GET' || req.method === 'HEAD'
    // An unknown API route or a missing asset keeps the JSON 404 of
    // notFoundMiddleware: answering index.html would hide the mistake
    const isOutsidePages = ['/api', '/assets'].some(
      (prefix) => req.path === prefix || req.path.startsWith(`${prefix}/`),
    )
    if (!isPageRequest || isOutsidePages) {
      next()
      return
    }

    // index.html must never be cached: it names the assets of the current build
    res.setHeader('Cache-Control', 'no-cache')
    res.sendFile(path.join(distDir, 'index.html'))
  })

  return router
}
