import type { Server } from 'node:http'
import { createApp } from './app.js'
import { env } from './env.js'
import { prisma } from './lib/prisma.js'
import { redis } from './lib/redis.js'
import { logger } from './lib/logger.js'
import { assertHnswIndexPresent } from './storage/embedding.storage.js'

// Starts the server and binds the application to `port` with a graceful shutdown
export function startServer(port: number = env.PORT): Server {
  const server = createApp().listen(port, () => {
    logger.info(`🎊 backend listening on port ${String(port)}`)
  })

  // Waits for the server to close, then disconnects from the database and Redis before exiting
  const shutdown = (): void => {
    server.close(() => {
      void Promise.allSettled([prisma.$disconnect(), redis.quit()]).then(() => {
        process.exit(0)
      })
    })
  }

  process.once('SIGTERM', shutdown)
  process.once('SIGINT', shutdown)

  return server
}

/**
 * Checks that the pgvector HNSW index exists. In development a missing index is
 * only logged: a `prisma migrate dev` may have dropped it, and the app still
 * works. In production it is fatal: the index comes with the deployed
 * migrations, so its absence means the database is not in the state they define.
 */
export async function checkHnswIndex(
  nodeEnv: (typeof env)['NODE_ENV'],
  exit: (code: number) => void = (code) => process.exit(code),
): Promise<void> {
  try {
    await assertHnswIndexPresent()
  } catch (err) {
    logger.error('HNSW index check failed', {
      stack: err instanceof Error ? err.stack : String(err),
    })
    if (nodeEnv === 'production') exit(1)
  }
}

// Avoid starting the server when running tests
if (env.NODE_ENV !== 'test') {
  // Checked before listening: in production a missing index stops the process
  // before any request is accepted
  void checkHnswIndex(env.NODE_ENV).then(() => startServer())
}
