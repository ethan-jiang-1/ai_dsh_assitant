/**
 * BUG-669 regression: the matter settle path must keep reading native `ask_user_question`
 * activity through the DSH 0.3.0 `sessionProjections.getProjections(session, keys)` wire view
 * (`{ active, settled }`), not the removed 0.2.2-era `checkpoint()` API. A missing service or
 * shape must read as "no active question" without throwing, and an active wire view must be
 * reported truthfully so a matter awaiting the principal is never auto-settled.
 */
import { describe, expect, it } from 'vitest'
import { hasActiveProjectionQuestion } from '../../packages/dsh-smart-assistant/src/host/matter-coordinator.ts'

const session = { header: { id: 'session-test' } }

function projectionsWithView(view: unknown): unknown {
  return {
    getProjections: (subject: unknown, keys: readonly string[]) => {
      expect(subject).toBe(session)
      expect(keys).toEqual(['userQuestions'])
      return { asOfSeq: 7, values: { userQuestions: view }, meta: {} }
    },
  }
}

describe('hasActiveProjectionQuestion (BUG-669)', () => {
  it('reports an active native question from the 0.3.0 wire view', () => {
    const projections = projectionsWithView({ active: [{ callId: 'call-1', questions: [{ id: 'q1', question: 'A or B?' }], state: 'open' }], settled: [] })
    expect(hasActiveProjectionQuestion(projections, session)).toBe(true)
  })

  it('reads false when the wire view has no active questions', () => {
    const projections = projectionsWithView({ active: [], settled: [{ callId: 'call-1' }] })
    expect(hasActiveProjectionQuestion(projections, session)).toBe(false)
  })

  it('reads false when the userQuestions key is absent from values', () => {
    const projections = {
      getProjections: () => ({ asOfSeq: 7, values: {}, meta: {} }),
    }
    expect(hasActiveProjectionQuestion(projections, session)).toBe(false)
  })

  it('reads false without throwing when getProjections is missing (service absent or reshaped)', () => {
    expect(hasActiveProjectionQuestion({}, session)).toBe(false)
    expect(hasActiveProjectionQuestion({ checkpoint: () => ({}) }, session)).toBe(false)
    expect(hasActiveProjectionQuestion(undefined, session)).toBe(false)
    expect(hasActiveProjectionQuestion(null, session)).toBe(false)
  })

  it('reads false without throwing when getProjections rejects the read', () => {
    const projections = {
      getProjections: () => { throw new Error('projection view error') },
    }
    expect(hasActiveProjectionQuestion(projections, session)).toBe(false)
  })
})
