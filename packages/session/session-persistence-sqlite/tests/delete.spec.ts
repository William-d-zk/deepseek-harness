/** Session removal on the Segment store: what goes, and what other histories keep. @module */
import { randomUUID } from 'node:crypto'
import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { expect, it, onTestFinished, vi } from 'vitest'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import type { ToolCallId } from '@deepseek-ai/dsh-llm'
import { brandString } from '@deepseek-ai/dsh-brand'
import { SessionId, SessionSeq } from '@deepseek-ai/dsh-session'
import type { SessionEvent, SessionHeader } from '@deepseek-ai/dsh-session'
import { SessionAlreadyOwnedError } from '@deepseek-ai/dsh-session-persistence'
import { meta, oneTurnLog } from '../../session-persistence/tests/contract.ts'
import { SessionWriteLease } from '../src/lease.ts'
import { sessionDir } from '../src/paths.ts'
import { SqliteStore } from '../src/sqlite.ts'
import type { SqliteStoreOptions } from '../src/sqlite.ts'
import { forkSession, headSegment, sqliteLogs } from './fixtures/store.ts'

const day = 86_400_000
const turnLength = oneTurnLog().length

/** One tool call stored after a complete turn, which derives a `tool_calls` row. */
const call = (seq: number): SessionEvent<'tool/call'> => ({ type: 'tool/call', seq: SessionSeq(seq), time: 100 + seq,
  data: { turn: 1, step: 0, callId: brandString<ToolCallId>(`call-${seq}`), name: 'echo', arguments: '{}' } })

/** One old user message, large enough for an archive of its own. */
const oldMessage = (time: number): SessionEvent => ({ type: 'user/message', surfaceOp: 'append', seq: SessionSeq(0), time,
  data: createUserMessage({ content: [{ type: 'text', text: 'x'.repeat(16_384) }], source: { kind: 'user' } }) })

/**
 * An opened store over private storage, with a second connection that reads what a store committed.
 * @returns the store, its root, a factory for further stores over the same files, and observations of durable rows.
 */
async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'dsh-sqlite-delete-'))
  const path = join(root, 'sessions.sqlite')
  const opened: SqliteStore[] = []
  const inspect = new DatabaseSync(path)
  onTestFinished(async () => {
    let failures: unknown[]
    try {
      const results = await Promise.allSettled(opened.map(store => store.close()))
      failures = results.filter(result => result.status === 'rejected').map((result): unknown => result.reason)
    } finally {
      if (inspect.isOpen) inspect.close()
      await rm(root, { recursive: true, force: true })
    }
    if (failures.length > 0) throw new AggregateError(failures, 'Delete fixture disposal failed')
  })
  const open = async (overrides: Partial<SqliteStoreOptions> = {}) => {
    const store = sqliteLogs(path, root, overrides)
    opened.push(store)
    await store.start()
    return store
  }
  const store = await open()
  const count = (table: 'sessions' | 'segments' | 'segment_paths' | 'events' | 'tool_calls' | 'cold_segments'): number =>
    Number(inspect.prepare(`SELECT count(*) AS count FROM ${table}`).get()?.count)
  const segment = (id: number) => inspect.prepare('SELECT segment_id FROM segments WHERE segment_id = ?').get(id)
  return { root, path, store, inspect, open, count, segment }
}

/** Store one Session through a handle that is closed before the call returns. */
async function write(store: SqliteStore, header: SessionHeader, events: readonly SessionEvent[] = oneTurnLog()): Promise<void> {
  const handle = await store.create(header)
  try { await handle.append(events); await handle.flush() } finally { await handle.close() }
}

/** Read a Session's whole history through a read handle. */
async function history(store: SqliteStore, id: SessionId) {
  const handle = await store.open(id, 'read')
  try { return (await handle.read()).events } finally { await handle.close() }
}

it('delete removes a root Session with its Segment, events, path and derived rows, then reports it unheld', async () => {
  const f = await fixture()
  const header = meta('solo', '/work')
  await write(f.store, header, [...oneTurnLog(), call(turnLength)])
  expect(f.count('tool_calls')).toBe(1)

  expect(await f.store.delete(header.id)).toBe(true)

  for (const table of ['sessions', 'segments', 'segment_paths', 'events', 'tool_calls'] as const) {
    expect(f.count(table), table).toBe(0)
  }
  expect(await f.store.stat(header.id)).toBeUndefined()
  expect(await f.store.delete(header.id)).toBe(false)
})

it('delete of a fork keeps the forked Session, whose head Segment is the history they share', async () => {
  const f = await fixture()
  const parent = meta('parent', '/work'), child = SessionId('child')
  await write(f.store, parent)
  const stored = await history(f.store, parent.id)
  await forkSession(f.store, parent.id, child, stored.slice(0, 3))
  const shared = headSegment(f.inspect, parent.id)

  expect(await f.store.delete(child)).toBe(true)

  // Only the fork's own Segment went: the parent's head Segment is its own history.
  expect(f.count('sessions')).toBe(1)
  expect(f.count('segments')).toBe(1)
  expect(f.segment(shared)).toEqual({ segment_id: shared })
  expect(f.count('events')).toBe(turnLength)
  expect(await history(f.store, parent.id)).toEqual(stored)
})

it('delete keeps the history a fork still runs through, whichever side is removed first', async () => {
  const f = await fixture()
  const parent = meta('parent', '/work'), child = SessionId('child')
  await write(f.store, parent)
  await forkSession(f.store, parent.id, child, (await history(f.store, parent.id)).slice(0, 3))
  const shared = headSegment(f.inspect, parent.id)
  const forked = await history(f.store, child)

  // The fork continues the parent's head Segment, so removing the parent keeps it.
  expect(await f.store.delete(parent.id)).toBe(true)
  expect(f.count('sessions')).toBe(1)
  expect(f.segment(shared)).toEqual({ segment_id: shared })
  expect(await history(f.store, child)).toEqual(forked)

  // With its last reader gone, the shared Segment goes with the fork's own.
  expect(await f.store.delete(child)).toBe(true)
  expect(f.count('segments')).toBe(0)
  expect(f.count('events')).toBe(0)
  expect(f.count('segment_paths')).toBe(0)
})

it('delete keeps a Segment that a Segment outside every history continues', async () => {
  const f = await fixture()
  const header = meta('continued', '/work')
  await write(f.store, header)
  const head = headSegment(f.inspect, header.id)
  f.inspect.exec('BEGIN IMMEDIATE')
  try {
    f.inspect.prepare('INSERT INTO segments (segment_uuid, parent_id, base_seq) VALUES (?, ?, 0)').run(randomUUID(), head)
    f.inspect.exec('COMMIT')
  } catch (error: unknown) { f.inspect.exec('ROLLBACK'); throw error }

  expect(await f.store.delete(header.id)).toBe(true)

  expect(f.count('sessions')).toBe(0)
  expect(f.count('segments')).toBe(2)
  expect(f.count('events')).toBe(turnLength)
})

/**
 * Store one idle Session, close the store, and open another that archives after a week.
 * @returns the archiving store, the Session, and its archive directory, once the Session is archived.
 */
async function archived() {
  const f = await fixture()
  const old = Date.now() - 8 * day
  const header: SessionHeader = { ...meta('idle', '/work'), createdAt: old }
  await write(f.store, header, [oldMessage(old)])
  await f.store.close()
  // The first archiving pass runs when a store with an idle age opens; the one above archives nothing.
  const archiving = await f.open({ coldAfterDays: 7 })
  await expect.poll(() => f.count('cold_segments'), { timeout: 5_000 }).toBe(1)
  const directory = `${f.path}.cold`
  expect(await readdir(directory)).toHaveLength(1)
  return { f, header, archiving, directory }
}

it('delete removes the cold archive of an archived Session', async () => {
  const { f, header, archiving, directory } = await archived()

  expect(await archiving.delete(header.id)).toBe(true)

  expect(f.count('cold_segments')).toBe(0)
  expect(f.count('segments')).toBe(0)
  expect(await readdir(directory)).toEqual([])
})

it('delete stops a warm of an archived Session that no reader waits for', async () => {
  const { f, header, archiving, directory } = await archived()
  // A warm without a signal outlives its readers, so it is the removal that stops it.
  const db = await archiving['database']()
  const row = archiving['row'](db, header.id)
  if (row === undefined) throw new Error('Missing archived fixture')
  const warm = archiving['ensureWarm'](db, archiving['parseHeader'](header.id, row.header), row)

  expect(await archiving.delete(header.id)).toBe(true)

  await expect(warm).rejects.toThrow()
  expect(f.count('sessions')).toBe(0)
  expect(await readdir(directory)).toEqual([])
})

it('delete leaves the open handles of other Sessions alone', async () => {
  const f = await fixture()
  const removed = meta('removed', '/work'), kept = meta('kept', '/work')
  await write(f.store, removed)
  await write(f.store, kept)
  const reader = await f.store.open(kept.id, 'read')

  expect(await f.store.delete(removed.id)).toBe(true)

  expect(f.count('sessions')).toBe(1)
  expect((await reader.read()).events).toEqual(oneTurnLog())
  await reader.close()
})

it('delete refuses a Session whose write lease another holder owns, and removes it once released', async () => {
  const f = await fixture()
  const header = meta('leased', '/work')
  await write(f.store, header)
  const lease = await SessionWriteLease.acquire(sessionDir(f.root, header.cwd, header.id), header.id)
  try {
    await expect(f.store.delete(header.id)).rejects.toBeInstanceOf(SessionAlreadyOwnedError)
    expect(f.count('sessions')).toBe(1)
  } finally { await lease.release() }

  expect(await f.store.delete(header.id)).toBe(true)
  expect(f.count('sessions')).toBe(0)
})

it('delete reports a Session unheld when another remover took it before the lease was acquired', async () => {
  const f = await fixture()
  const header = meta('raced', '/work')
  await write(f.store, header)
  const remover = await f.open()
  const acquire = f.store['acquireWriteLease']
  const raced = vi.fn(async (id: SessionHeader, created: boolean) => {
    await remover.delete(header.id)
    return acquire.call(f.store, id, created)
  })
  f.store['acquireWriteLease'] = raced
  onTestFinished(() => { f.store['acquireWriteLease'] = acquire })

  expect(await f.store.delete(header.id)).toBe(false)

  expect(raced).toHaveBeenCalledTimes(1)
  expect(f.count('sessions')).toBe(0)
})

it('delete leaves a committed Session untouched when cancelled before its transaction', async () => {
  const f = await fixture()
  const header = meta('cancelled', '/work')
  await write(f.store, header)
  const cancellation = new AbortController()
  cancellation.abort()

  await expect(f.store.delete(header.id, cancellation.signal)).rejects.toThrow()

  expect(f.count('sessions')).toBe(1)
  expect(f.count('events')).toBe(turnLength)
  expect(await f.store.stat(header.id)).toBeDefined()
})
