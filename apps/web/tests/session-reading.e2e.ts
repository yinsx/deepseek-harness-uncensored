/** The shipped Web Host shares reading records across followers and reconnects. */
import { readFile } from 'node:fs/promises'
import type {} from '@deepseek-ai/dsh-client-ui-session-status'
import { expect, it } from 'vitest'
import { launchWebScaffold, seedSession } from './scaffold.ts'

it('shares a reading mark sent through the Web gateway and includes it on reattach', async () => {
  const scaffold = await launchWebScaffold()
  try {
    const fixture = new URL('../../../snapshots/web/fresh-round-trip/session.v3.jsonl', import.meta.url)
    const id = await seedSession(scaffold, await readFile(fixture, 'utf8'), 'session-reading')
    const service = scaffold.ctx.sessionStatus
    const lifetime = new AbortController()
    const left = service.follow(lifetime.signal)[Symbol.asyncIterator]()
    const right = service.follow(lifetime.signal)[Symbol.asyncIterator]()
    try {
      expect((await left.next()).value).toEqual({ type: 'baseline', items: [] })
      expect((await right.next()).value).toEqual({ type: 'baseline', items: [] })
      const response = await scaffold.hostFetch('/api/sessionStatus/mark', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          type: 'client-request', rpcId: 'reading-mark', method: 'sessionStatus/mark',
          payload: { args: { sessionId: id, action: { type: 'unread' } } },
        }),
      })
      expect(response.ok).toBe(true)
      expect(await response.json()).toMatchObject({ result: { ok: true } })
      const state = { sessionId: id, completedTurn: 0, readTurn: 0, failed: false, manualUnread: true }
      expect((await left.next()).value).toEqual({ type: 'changed', state })
      expect((await right.next()).value).toEqual({ type: 'changed', state })
      await right.return?.()
      const reopened = service.follow(lifetime.signal)[Symbol.asyncIterator]()
      try { expect((await reopened.next()).value).toEqual({ type: 'baseline', items: [state] }) }
      finally { await reopened.return?.() }
    } finally {
      lifetime.abort()
      await Promise.all([left.return?.(), right.return?.()])
    }
  } finally { await scaffold.close() }
}, 30_000)
