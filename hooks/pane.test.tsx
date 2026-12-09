import { expect, test } from 'claude-code/testing'

import type { Snapshot } from '../types'

const PANE = {
  plugin: 'my-merge-radar',
  component: 'Pane',
  requestId: 'my-merge-radar',
  props: {
    title: 'Merge Radar',
    isFocused: false,
    bodyColumns: 80,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 40 },
    view: {},
  },
} as const

const session = (name: string, branch: string, isSelf = false) => ({
  sessionId: `${name}-id`,
  name,
  status: 'busy',
  cwd: '/repo',
  lastCwd: '/repo',
  gitBranch: branch,
  lastAt: null,
  isSelf,
})

const SNAP: Snapshot = {
  ok: true,
  repo: { top: '/repo', mainRoot: '/repo', base: 'main', name: 'repo' },
  base: { name: 'main', sha: 'abc1234', when: '2 hours ago', upstream: 'origin/main [ahead 3]', sessions: [session('eu', 'main', true)] },
  branches: [
    {
      name: 'work/pronta', sha: 'aaa1111', date: '2026-12-08', when: '1 hour ago', upstream: '', track: '',
      ahead: 2, behind: 0, merged: false, isRemote: false, worktree: '/wt/pronta', harness: null,
      commits: [{ short: 'aaa1111', subject: 'feat: pronta', when: '1 hour ago', author: 'R' }],
      conflicts: [], dirty: [], sessions: [],
      sprint: { path: 'docs/s1/status.md', matchedBy: null, etapa: 'concluída', deploy: '🟢', a3: 'concluído', a4: 'concluído', complete: true, reviewed: true },
      blockers: [], notes: [], safe: true,
    },
    {
      name: 'work/em-curso', sha: 'bbb2222', date: '2026-12-07', when: '1 day ago', upstream: '', track: '',
      ahead: 5, behind: 4, merged: false, isRemote: false, worktree: '/wt/em-curso',
      harness: { slug: 'em-curso', ffBranch: 'main', scope: ['page:Home'], worktree: '/wt/em-curso', createdAt: null },
      commits: [], conflicts: ['lib/a.dart'], dirty: [' M lib/b.dart'], sessions: [session('outra', 'work/em-curso')],
      sprint: null,
      blockers: ['Merge conflict expected with main in 1 file(s)', 'Open Claude conversation: outra (busy)'],
      notes: ['4 commit(s) behind main: merging brings main along'], safe: false,
    },
  ],
  merged: [],
  graph: {
    lanes: 2,
    rows: [
      { short: 'aaa1111', subject: 'feat: pronta', when: '1h', author: 'R', lane: 0, refs: ['work/pronta'], isMerge: false, segs: [[0, 0]] },
      { short: 'bbb2222', subject: 'wip', when: '1d', author: 'R', lane: 1, refs: ['work/em-curso'], isMerge: false, segs: [[0, 0], [1, 0]] },
      { short: 'abc1234', subject: 'base', when: '2h', author: 'R', lane: 0, refs: ['main'], isMerge: false, segs: [] },
    ],
  },
  flutterflow: { available: true, active: 'main', open: [{ name: 'main', id: 'x', active: true, closed: false }], closedCount: 3, error: null, fetchedAt: '10:00', head: 'H' },
  sessionsTotal: 2,
  generatedAt: '10:00:00',
}

const seed = (lang: 'en' | 'pt') => (_: unknown, e: { key: string }, next: (e: never) => unknown) => {
  if (e.key === 'snapshot') return { value: { value: { shape: 'snap-1', value: SNAP }, version: 1 } }
  if (e.key === 'lang') return { value: { value: lang, version: 1 } }
  return next(e as never)
}

test('draws the branches and the verdict on every surface, in English', async ($, on) => {
  on('state.get', seed('en') as never)

  for (const surface of ['terminal', 'desktop', 'vscode', 'mobile'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    expect((await ui.find({ type: 'Text', text: /Safe to merge/ }))?.text).toContain('Safe')
    expect((await ui.find({ type: 'Text', text: /Do not merge yet/ }))?.text).toContain('2 blocker')
    expect(await ui.find({ type: 'Text', text: /Open Claude conversation: outra/ })).toBeTruthy()
    await ui.unmount()
  }
})

test('draws in Portuguese when the language is pt', async ($, on) => {
  on('state.get', seed('pt') as never)

  for (const surface of ['terminal', 'vscode'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    expect(await ui.find({ type: 'Text', text: /Seguro para merge/ })).toBeTruthy()
    expect((await ui.find({ type: 'Text', text: /Não mergear agora/ }))?.text).toContain('2 bloqueio')
    await ui.unmount()
  }
})

test('with no data yet, it says it is collecting', async $ => {
  const ui = await $.ui.mount({ ...PANE, surface: 'vscode' })
  expect(await ui.find({ type: 'Text', text: /Collecting/ })).toBeTruthy()
  await ui.unmount()
})
