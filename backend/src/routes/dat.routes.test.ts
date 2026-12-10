import request from 'supertest'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp } from '../app.js'
import { env } from '../env.js'
import { redis } from '../lib/redis.js'
import {
  importDatFile,
  getDatCatalog,
  listPlatformsCatalog,
  deleteDatFile,
  importDatContent,
} from '../service/dat-import.service.js'

// Mocks the necessary functions for testing
vi.mock('../service/dat-import.service.js', () => ({
  importDatFile: vi.fn(),
  importDatContent: vi.fn(),
  getDatCatalog: vi.fn(),
  listPlatformsCatalog: vi.fn(),
  deleteDatFile: vi.fn(),
}))

// requireAuth runs for real: Redis resolves the session cookie to a user
vi.mock('../lib/redis.js', () => ({
  redis: { get: vi.fn(), expire: vi.fn() },
}))

const AUTH_COOKIE = `${env.SESSION_COOKIE_NAME}=tok123`

// A client logged in through the session cookie
function authed() {
  return request.agent(createApp()).set('Cookie', AUTH_COOKIE)
}

// Tests for the .dat catalog endpoints, through the real Express app
describe('dat routes', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.mocked(redis.get).mockResolvedValue('user-1')
    vi.mocked(redis.expire).mockResolvedValue(1)
  })

  // Catalogs are shared, but reading or changing them still needs a session
  describe('authentication', () => {
    it.each([
      ['get', '/api/dat'],
      ['get', '/api/platforms'],
      ['post', '/api/dat/import'],
      ['post', '/api/dat/upload?fileName=x.dat'],
      ['delete', '/api/dat/6f1c1f63-3a5e-4c6b-9a57-1f0d7a1b2c3d'],
    ] as const)('%s %s answers 401 without a session', async (method, path) => {
      const response = await request(createApp())[method](path)

      expect(response.status).toBe(401)
      expect(response.body.error.code).toBe('UNAUTHENTICATED')
      expect(importDatFile).not.toHaveBeenCalled()
      expect(importDatContent).not.toHaveBeenCalled()
      expect(deleteDatFile).not.toHaveBeenCalled()
    })
  })

  describe('GET /dat', () => {
    it('must return the dat catalog wrapped in a data key', async () => {
      vi.mocked(getDatCatalog).mockResolvedValue([{ id: 'dat-1' }] as never)

      const response = await authed().get('/api/dat')

      expect(response.status).toBe(200)
      expect(response.body).toEqual({ data: [{ id: 'dat-1' }] })
    })
  })

  describe('POST /dat/import', () => {
    it('must reject a request with a missing fileName', async () => {
      const response = await authed().post('/api/dat/import').send({})

      expect(response.status).toBe(400)
      expect(importDatFile).not.toHaveBeenCalled()
    })

    it('must reject a request with an empty fileName', async () => {
      const response = await authed()
        .post('/api/dat/import')
        .send({ fileName: '' })

      expect(response.status).toBe(400)
      expect(importDatFile).not.toHaveBeenCalled()
    })

    it('must call importDatFile and return 201 with the result', async () => {
      vi.mocked(importDatFile).mockResolvedValue({
        datFile: { id: 'dat-1' },
        insertedEntries: 2,
      } as never)

      const response = await authed()
        .post('/api/dat/import')
        .send({ fileName: 'snes.dat' })

      expect(response.status).toBe(201)
      expect(importDatFile).toHaveBeenCalledWith('snes.dat')
      expect(response.body).toEqual({
        datFile: { id: 'dat-1' },
        insertedEntries: 2,
      })
    })
  })

  describe('GET /platforms', () => {
    it('must return the platform list', async () => {
      vi.mocked(listPlatformsCatalog).mockResolvedValue([
        { id: 'platform-1', slug: 'nintendo-nes', name: 'Nintendo - NES' },
      ] as never)

      const response = await authed().get('/api/platforms')

      expect(response.status).toBe(200)
      expect(response.body).toEqual([
        { id: 'platform-1', slug: 'nintendo-nes', name: 'Nintendo - NES' },
      ])
    })

    it('must forward an unexpected failure as a 500', async () => {
      vi.mocked(listPlatformsCatalog).mockRejectedValue(new Error('db down'))

      const response = await authed().get('/api/platforms')

      expect(response.status).toBe(500)
    })
  })

  describe('DELETE /dat/:id', () => {
    it('must reject an invalid id (not a uuid)', async () => {
      const response = await authed().delete('/api/dat/not-a-uuid')

      expect(response.status).toBe(400)
      expect(deleteDatFile).not.toHaveBeenCalled()
    })

    it('must call deleteDatFile and return 204 with no body', async () => {
      vi.mocked(deleteDatFile).mockResolvedValue({ id: 'dat-1' } as never)

      const id = '123e4567-e89b-12d3-a456-426614174000'
      const response = await authed().delete(`/api/dat/${id}`)

      expect(response.status).toBe(204)
      expect(deleteDatFile).toHaveBeenCalledWith(id)
    })
  })

  describe('POST /dat/upload', () => {
    it('must import the raw body under the given file name', async () => {
      vi.mocked(importDatContent).mockResolvedValue({
        datFile: { id: 'dat-1' },
        insertedEntries: 2,
      } as never)

      const response = await authed()
        .post('/api/dat/upload?fileName=Nintendo%20-%20Game%20Boy.dat')
        .set('Content-Type', 'application/octet-stream')
        .send(Buffer.from('<datafile/>'))

      expect(response.status).toBe(201)
      expect(importDatContent).toHaveBeenCalledWith(
        'Nintendo - Game Boy.dat',
        Buffer.from('<datafile/>'),
      )
    })

    it('must reject a request without fileName', async () => {
      const response = await authed()
        .post('/api/dat/upload')
        .set('Content-Type', 'application/octet-stream')
        .send(Buffer.from('<datafile/>'))

      expect(response.status).toBe(400)
      expect(importDatContent).not.toHaveBeenCalled()
    })

    it('must reject an empty file', async () => {
      const response = await authed()
        .post('/api/dat/upload?fileName=empty.dat')
        .set('Content-Type', 'application/octet-stream')
        .send(Buffer.alloc(0))

      expect(response.status).toBe(400)
      expect(importDatContent).not.toHaveBeenCalled()
    })
  })
})
