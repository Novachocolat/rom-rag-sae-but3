import cors from 'cors'
import express, { type Express } from 'express'
import helmet from 'helmet'
import cookieParser from 'cookie-parser'
import { env } from './env.js'
import { requestIdMiddleware } from './middleware/request-id.middleware.js'
import { rootRouter } from './routes/index.js'
import { notFoundMiddleware } from './middleware/not-found.middleware.js'
import { errorMiddleware } from './middleware/error.middleware.js'
import { docsRouter, isDocsEnabled } from './routes/docs.routes.js'
import {
  createFrontendRouter,
  isFrontendServed,
} from './routes/frontend.routes.js'

// Builds the Express application without binding a port
export function createApp(): Express {
  const app = express()

  // Every middleware must follow this order to ensure data integrity and error handling
  app.use(requestIdMiddleware) // Adds an UUID to identify each request

  // Baseline hardening. The app is served over plain HTTP on localhost (no
  // TLS, see SECURITY.md): upgrading requests and HSTS would send the browser
  // to an HTTPS version that does not exist
  app.use(
    helmet({
      contentSecurityPolicy: { directives: { upgradeInsecureRequests: null } },
      strictTransportSecurity: false,
    }),
  )
  app.use(cors({ credentials: true, origin: env.CORS_ORIGIN })) // Only allow known origins to query routes

  app.use(express.json()) // JSON body parsing for every route
  app.use(cookieParser()) // `req.cookies` can be parsed easily

  // Swagger UI and OpenAPI document, outside production only
  if (isDocsEnabled(env.NODE_ENV)) {
    app.use('/api', docsRouter) // GET /api/docs, GET /api/docs.json
  }

  // Every backend routes use `/api` as a base
  app.use('/api', rootRouter)

  // Production only: the built frontend, from the same origin as the API
  if (isFrontendServed(env.NODE_ENV)) {
    app.use(createFrontendRouter())
  }

  app.use(notFoundMiddleware) // Always throws 404 at any unknown route
  app.use(errorMiddleware) // Catches any error (if any)

  return app
}
