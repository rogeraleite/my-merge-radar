import { expect, test } from 'claude-code/testing'

import type { Snapshot } from '../types'

import { agentIcon, mergeParts, span } from './register'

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
      sprint: { path: 'docs/s1/status.md', matchedBy: null, title: 'v1 · s1-ready', goal: 'Add the new checkout sheet', etapa: 'concluída', deploy: '🟢', a3: 'concluído', a4: 'concluído', complete: true, reviewed: true },
      description: null,
      areas: { files: 3, folders: [{ path: 'lib/checkout', files: 2 }, { path: 'docs/s1', files: 1 }], more: 0 },
      history: [{ sessionId: 'old-id', title: 'Checkout sheet', prompts: ['Build the checkout sheet with the new totals'], first: null, last: null, lastAgo: '2 day(s) ago', lines: 40, name: null, status: 'closed', isSelf: false }],
      historyMore: 1,
      blockers: [], notes: [], safe: true,
      triage: { verdict: 'keep', reasons: ['Last commit 0 day(s) ago'], days: 0, canDelete: false, deleteBlock: null },
    },
    {
      name: 'work/em-curso', sha: 'bbb2222', date: '2026-12-07', when: '1 day ago', upstream: '', track: '',
      ahead: 5, behind: 4, merged: false, isRemote: false, worktree: '/wt/em-curso',
      harness: { slug: 'em-curso', ffBranch: 'main', scope: ['page:Home'], worktree: '/wt/em-curso', createdAt: null },
      commits: [], conflicts: ['lib/a.dart'], dirty: [' M lib/b.dart'], sessions: [session('outra', 'work/em-curso')],
      sprint: null,
      description: 'Try the new cache', areas: null, history: [], historyMore: 0,
      blockers: ['Merge conflict expected with main in 1 file(s)', 'Open Claude conversation: outra (busy)'],
      notes: ['4 commit(s) behind main: merging brings main along'], safe: false,
      triage: { verdict: 'keep', reasons: ['Open conversation on it'], days: 1, canDelete: false, deleteBlock: 'Open conversation on it' },
    },
    {
      name: 'origin/old/wizard', sha: 'ccc3333', date: '2026-10-01', when: '9 weeks ago', upstream: '', track: '',
      ahead: 1, behind: 600, merged: false, isRemote: true, worktree: null, harness: null,
      commits: [{ short: 'ccc3333', subject: 'Set up analytics', when: '9 weeks ago', author: 'bot' }],
      conflicts: [], dirty: [], sessions: [], sprint: null, description: null, areas: null, history: [], historyMore: 0,
      blockers: [], notes: ['Only on the remote (no local branch)'], safe: true,
      triage: { verdict: 'stale', reasons: ['No commit for 63 day(s), no open conversation and nothing uncommitted: looks abandoned'], days: 63, canDelete: true, deleteBlock: null },
    },
  ],
  merged: [],
  graph: {
    lanes: 2,
    rows: [
      {
        sha: 'aaa1111000', short: 'aaa1111', subject: 'Checkout sheet shows the totals · feat(s1): pronta', human: 'Checkout sheet shows the totals', tech: 'feat(s1): pronta',
        when: '1h', author: 'R', lane: 0, refs: ['work/pronta'], isMerge: false, segs: [[0, 0]], chats: ['outra-id'], here: [],
      },
      {
        sha: 'bbb2222000', short: 'bbb2222', subject: 'wip', human: null, tech: null,
        when: '1d', author: 'R', lane: 1, refs: ['work/em-curso'], isMerge: false, segs: [[0, 0], [1, 0]], chats: [], here: ['outra-id'],
      },
      {
        sha: 'abc1234000', short: 'abc1234', subject: 'base', human: null, tech: null,
        when: '2h', author: 'R', lane: 0, refs: ['main'], isMerge: false, segs: [], chats: [], here: [],
      },
    ],
  },
  chats: [{ sessionId: 'outra-id', name: 'outra', emblem: '🧾', feature: 'Try the cache', branch: 'work/em-curso', status: 'busy', isSelf: false, color: 1 }],
  flutterflow: { available: true, active: 'main', open: [{ name: 'main', id: 'x', active: true, closed: false }], closedCount: 3, error: null, fetchedAt: '10:00', head: 'H' },
  sessionsTotal: 2,
  generatedAt: '10:00:00',
  pulse: {
    number: 3,
    since: { kind: 'pulse', label: 'version-pulse/pulse-002.html', sha: 'abc123456' },
    sinceFull: 'abc1234567890',
    epics: [
      { name: 'feat/checkout', how: 'merge', closedAt: '2026-12-01T10:00:00Z', when: '8 day(s) ago', title: 'S1', goal: 'Checkout sheet', tip: 't1', fork: 'f1' },
      { name: 'feat/cache', how: 'squash', closedAt: '2026-12-02T10:00:00Z', when: '7 day(s) ago', title: null, goal: null, tip: 't2', fork: 'f2' },
    ],
    threshold: 5,
    ready: false,
    dir: 'version-pulse',
    lastFile: 'version-pulse/pulse-002.html',
    commits: 12,
  },
  ledger: { open: {}, closed: [] },
}

const seed = (lang: 'en' | 'pt') => (_: unknown, e: { key: string }, next: (e: never) => unknown) => {
  if (e.key === 'snapshot') return { value: { value: { shape: 'snap-4', value: SNAP }, version: 1 } }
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
    expect(await ui.find({ type: 'Text', text: /Add the new checkout sheet/ })).toBeTruthy()
    expect(await ui.find({ type: 'Text', text: /Checkout sheet/ })).toBeTruthy()
    expect(await ui.find({ type: 'Text', text: /Build the checkout sheet/ })).toBeTruthy()
    expect(await ui.find({ type: 'Text', text: /Changes 3 file/ })).toBeTruthy()
    expect(await ui.find({ type: 'Text', text: /Try the new cache/ })).toBeTruthy()
    expect((await ui.find({ key: 'sum-work/pronta' }))?.props.label).toBe('Summarize with Claude')
    await ui.unmount()
  }
})

test('shows the mission card mission-band left for an open conversation', async ($, on) => {
  const mission = {
    feature: 'Config cascade', ref: 'V6-006', source: 'docs/delivery/v6-plan.md#cascade', sprint: 'v6 · S2', summary: 'Resolve config by city', emblem: '🧾',
    stories: [
      { id: 'S1', title: 'City rule', status: 'done' as const },
      { id: 'S2', title: 'Accountant screen', status: 'doing' as const },
      { id: 'S3', title: 'Snapshot', status: 'todo' as const },
    ],
    updatedAgo: '5 minute(s) ago', staleTurns: 0,
  }
  const withMission: Snapshot = {
    ...SNAP,
    branches: SNAP.branches.map(b =>
      b.name === 'work/em-curso' ? { ...b, sessions: b.sessions.map(x => ({ ...x, mission })) } : b,
    ),
  }
  on('state.get', ((_: unknown, e: { key: string }, next: (e: never) => unknown) =>
    e.key === 'snapshot' ? { value: { value: { shape: 'snap-4', value: withMission }, version: 1 } } : seed('en')(_, e, next)) as never)

  for (const surface of ['terminal', 'desktop', 'vscode', 'mobile'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    const head = (await ui.find({ type: 'Text', text: /V6-006 Config cascade/ }))?.text ?? ''
    expect(head).toContain('v6 · S2')
    expect(head).toContain('📄 docs/delivery/v6-plan.md')
    expect(head).not.toContain('#cascade')
    expect((await ui.find({ type: 'Text', text: /1\/3/ }))?.text).toContain('Accountant screen')
    expect(await ui.find({ type: 'Text', text: /Resolve config by city/ })).toBeTruthy()
    await ui.unmount()
  }
})

test('draws in Portuguese when the language is pt', async ($, on) => {
  on('state.get', seed('pt') as never)

  for (const surface of ['terminal', 'vscode'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    expect(await ui.find({ type: 'Text', text: /Seguro para merge/ })).toBeTruthy()
    expect((await ui.find({ type: 'Text', text: /Não mergear agora/ }))?.text).toContain('2 bloqueio')
    expect(await ui.find({ type: 'Text', text: /Trabalhada em/ })).toBeTruthy()
    await ui.unmount()
  }
})

test('with no data yet, it says it is collecting', async $ => {
  const ui = await $.ui.mount({ ...PANE, surface: 'vscode' })
  expect(await ui.find({ type: 'Text', text: /Collecting/ })).toBeTruthy()
  await ui.unmount()
})

test('the summary button asks the model with what the collector gathered', async ($, on) => {
  on('state.get', seed('en') as never)
  let asked = ''
  on('session.root', () => ({ value: '/repo' }) as never)
  on('process.run', async (_$, e) => {
    expect(e.argv.join(' ')).toContain('about')
    return { value: { exitCode: 0, stdout: JSON.stringify({ ok: true, context: 'Branch: work/em-curso' }), stderr: '', isStdoutTruncated: false, isStderrTruncated: false } } as never
  })
  on('model.complete', async (_$, e) => {
    asked = JSON.stringify(e)
    return { value: { isAnswered: true, text: 'It adds a cache to the home page.', usage: { input_tokens: 1, output_tokens: 1 } } } as never
  })
  const ui = await $.ui.mount({ ...PANE, surface: 'vscode' })
  await ui.press({ key: 'sum-work/em-curso' })
  let found = null
  for (let i = 0; i < 200 && !found; i += 1) {
    await Promise.resolve()
    found = await ui.find({ type: 'Text', text: /adds a cache to the home page/ })
  }
  const failed = await ui.find({ type: 'Text', text: /Summary failed|Summarizing/ })
  expect(failed?.text ?? 'none').toBe('none')
  expect(found).toBeTruthy()
  expect(asked).toContain('Branch: work/em-curso')
  expect(asked).toContain('haiku')
  await ui.unmount()
})

const ran = (stdout: unknown, exitCode = 0) =>
  ({ value: { exitCode, stdout: typeof stdout === 'string' ? stdout : JSON.stringify(stdout), stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }) as never

async function until<T>(probe: () => Promise<T | null | undefined>): Promise<T | null> {
  for (let i = 0; i < 400; i += 1) {
    const found = await probe()
    if (found) return found
    await Promise.resolve()
  }
  return null
}

test('the pulse section counts the epics and offers to generate it early', async ($, on) => {
  on('state.get', seed('en') as never)
  const ui = await $.ui.mount({ ...PANE, surface: 'vscode' })
  expect(await ui.find({ type: 'Text', text: /Version pulse 3/ })).toBeTruthy()
  expect(await ui.find({ type: 'Text', text: /2\/5 epic/ })).toBeTruthy()
  expect((await ui.find({ key: 'pulse-go' }))?.props.label).toBe('Generate version-pulse 3 early (2/5)')
  await ui.press({ key: 'pulse-epics' })
  expect(await until(() => ui.find({ type: 'Text', text: /feat\/checkout/ }))).toBeTruthy()
  await ui.unmount()
})

test('generating the pulse fills the message box with the facts file and the marker', async ($, on) => {
  on('state.get', seed('pt') as never)
  on('session.root', () => ({ value: '/repo' }) as never)
  on('store.get', () => ({ value: null, version: 0 }) as never)
  on('process.run', async (_$, e) => {
    if (e.argv[0] === 'git') return ran('/repo/.git\n')
    expect(e.argv).toContain('pulse')
    return ran({ ok: true, path: '/tmp/facts-3.md', number: 3, marker: 'n=3;base=deadbeef;at=X', dir: 'version-pulse', lastFile: 'version-pulse/pulse-002.html' })
  })
  let filled = ''
  const toasts: string[] = []
  on('ui.toast', (_$, e) => {
    toasts.push(String(e.text))
    return { value: undefined } as never
  })
  on('prompt.fill', async (_$, e) => {
    filled = e.text
    return { isFilled: true } as never
  })
  const ui = await $.ui.mount({ ...PANE, surface: 'vscode' })
  await ui.press({ key: 'pulse-go' })
  expect(await until(async () => filled || toasts[0] || null)).toBeTruthy()
  expect(toasts.join(' | ')).toBe('Pedido do pulso colocado na caixa de mensagem: revise e envie.')
  expect(filled).toContain('/tmp/facts-3.md')
  expect(filled).toContain('<meta name="version-pulse" content="n=3;base=deadbeef;at=X">')
  expect(filled).toContain('version-pulse/pulse-003.html')
  expect(filled).toContain('manual.html')
  await ui.unmount()
})

test('a stalled remote branch is deleted only after the confirmation', async ($, on) => {
  on('state.get', seed('en') as never)
  on('session.root', () => ({ value: '/repo' }) as never)
  on('store.get', () => ({ value: null, version: 0 }) as never)
  const calls: string[] = []
  on('process.run', async (_$, e) => {
    calls.push(e.argv.join(' '))
    if (e.argv[1] === 'rev-parse' && e.argv[2] === 'origin/old/wizard') return ran('ccc3333full\n')
    if (e.argv[0] === 'git' && e.argv[1] === 'rev-parse') return ran('/repo/.git\n')
    if (e.argv[0] === 'git') return ran('')
    return ran({ ok: false, error: 'not in this test' })
  })
  const ui = await $.ui.mount({ ...PANE, surface: 'vscode' })
  expect(await ui.find({ type: 'Text', text: /Stalled/ })).toBeTruthy()
  expect((await ui.find({ key: 'del-work/pronta' })) ?? null).toBe(null)
  await ui.press({ key: 'del-origin/old/wizard' })
  expect(calls.some(c => c.includes('push'))).toBe(false)
  const confirm = await until(() => ui.find({ key: 'del-yes-origin/old/wizard' }))
  expect(confirm?.props.label).toContain('on the remote')
  await ui.press({ key: 'del-yes-origin/old/wizard' })
  expect(await until(async () => calls.find(c => c.startsWith('git push')) ?? null)).toBe('git push origin --delete old/wizard')
  await ui.unmount()
})

test('explaining the commits shows a headline and one line per commit', async ($, on) => {
  on('state.get', seed('en') as never)
  on('session.root', () => ({ value: '/repo' }) as never)
  on('store.get', () => ({ value: null, version: 0 }) as never)
  on('store.set', () => ({ value: undefined }) as never)
  on('process.run', async (_$, e) => {
    if (e.argv[0] === 'git') return ran('/repo/.git\n')
    expect(e.argv).toContain('commits')
    return ran({ ok: true, branch: 'work/pronta', shorts: ['aaa1111'], context: 'Branch: work/pronta' })
  })
  on('model.complete', async () =>
    ({ value: { isAnswered: true, text: JSON.stringify({ headline: 'A new checkout sheet.', commits: [{ short: 'aaa1111', text: 'Adds the sheet with totals.' }] }), usage: { input_tokens: 1, output_tokens: 1 } } }) as never,
  )
  const ui = await $.ui.mount({ ...PANE, surface: 'vscode' })
  await ui.press({ key: 'exp-work/pronta' })
  expect(await until(() => ui.find({ type: 'Text', text: /A new checkout sheet/ }))).toBeTruthy()
  expect(await until(() => ui.find({ type: 'Text', text: /↳ Adds the sheet with totals/ }))).toBeTruthy()
  await ui.unmount()
})

const svgSource = async (ui: { find: (q: { type: string }) => Promise<{ props: Record<string, unknown> } | undefined> }) =>
  String((await ui.find({ type: 'Svg' }))?.props.source ?? '')

test('the graph leads with the plain-language title and marks the open conversations', async ($, on) => {
  on('state.get', seed('en') as never)
  const ui = await $.ui.mount({ ...PANE, surface: 'vscode' })
  expect(await ui.find({ type: 'Text', text: /Open conversations in this repository/ })).toBeTruthy()
  expect(await ui.find({ type: 'Text', text: /outra — Try the cache · on work\/em-curso · busy/ })).toBeTruthy()
  // Each commit is a row: its rails and dot drawn, then its text, which can be pressed.
  const first = (await ui.find({ type: 'Text', text: /^aaa1111 / }))?.text ?? ''
  expect(first).toContain(' work/pronta ')
  expect(first).toContain('🧾 Checkout sheet shows the totals · 1h')
  expect((await ui.find({ type: 'Text', text: /^bbb2222 / }))?.text).toContain(' ◀ 🧾 outra ')
  // A ring for the conversation that made the commit.
  expect(await svgSource(ui)).toContain('r="7.5" fill="none" stroke="#14a38b"')
  // Pressing the row opens a card that says what happened and who the emojis are.
  await ui.press({ key: 'commit-aaa1111000' })
  expect(await ui.find({ type: 'Text', text: /^Commit on work\/pronta$/ })).toBeTruthy()
  expect(await ui.find({ type: 'Text', text: /^Technical title: feat\(s1\): pronta$/ })).toBeTruthy()
  expect(await ui.find({ type: 'Text', text: /^■ 🧾 = outra — Try the cache · made by the chat$/ })).toBeTruthy()
  await ui.press({ key: 'commit-aaa1111000' })
  expect(await ui.find({ type: 'Text', text: /^Commit on work\/pronta$/ })).toBeFalsy()
  expect((await ui.find({ key: 'titles' }))?.props.label).toBe('Plain-language titles (2)')
  await ui.unmount()
})

test('a commit row is labelled with the emoji of the chat that made it and its title', async ($, on) => {
  on('state.get', seed('en') as never)
  const ui = await $.ui.mount({ ...PANE, surface: 'vscode' })
  expect((await ui.find({ key: 'commit-aaa1111000' }))?.props.label).toBe('🧾 Checkout sheet shows the totals')
  expect((await ui.find({ key: 'commit-bbb2222000' }))?.props.label).toBe('wip')
  // Three commits fit the first 60: nothing further down to show.
  expect(await ui.find({ key: 'graph-more' })).toBeFalsy()
  await ui.unmount()
})

test('a long graph shows 60 commits and a button that shows the next ones', async ($, on) => {
  const many = Array.from({ length: 130 }, (_, i) => ({
    ...SNAP.graph.rows[2]!, sha: `s${String(i).padStart(9, '0')}`, short: `s${i}`, subject: `commit ${i}`,
  }))
  const big: Snapshot = { ...SNAP, graph: { lanes: 1, rows: many } }
  on('state.get', ((_: unknown, e: { key: string }, next: (e: never) => unknown) =>
    e.key === 'snapshot' ? { value: { value: { shape: 'snap-4', value: big }, version: 1 } } : seed('en')(_, e, next)) as never)
  const ui = await $.ui.mount({ ...PANE, surface: 'vscode' })
  expect(await ui.find({ key: `commit-${many[59]!.sha}` })).toBeTruthy()
  expect(await ui.find({ key: `commit-${many[60]!.sha}` })).toBeFalsy()
  expect((await ui.find({ key: 'graph-more' }))?.props.label).toBe('Show 60 more commits')
  await ui.press({ key: 'graph-more' })
  expect(await ui.find({ key: `commit-${many[119]!.sha}` })).toBeTruthy()
  expect(await ui.find({ type: 'Text', text: /^120 commit\(s\) shown$/ })).toBeTruthy()
  await ui.press({ key: 'graph-less' })
  expect(await ui.find({ key: `commit-${many[60]!.sha}` })).toBeFalsy()
  await ui.unmount()
})

test('the graph reaches down to the latest commit of every open chat', async ($, on) => {
  const many = Array.from({ length: 130 }, (_, i) => ({
    ...SNAP.graph.rows[2]!, sha: `s${String(i).padStart(9, '0')}`, short: `s${i}`, subject: `commit ${i}`,
    chats: i === 99 ? ['outra-id'] : [],
  }))
  const deep: Snapshot = { ...SNAP, graph: { lanes: 1, rows: many, reach: 100 } }
  on('state.get', ((_: unknown, e: { key: string }, next: (e: never) => unknown) =>
    e.key === 'snapshot' ? { value: { value: { shape: 'snap-4', value: deep }, version: 1 } } : seed('en')(_, e, next)) as never)
  const ui = await $.ui.mount({ ...PANE, surface: 'vscode' })
  expect((await ui.find({ key: `commit-${many[99]!.sha}` }))?.props.label).toBe('🧾 commit 99')
  expect(await ui.find({ key: `commit-${many[100]!.sha}` })).toBeFalsy()
  expect(await ui.find({ key: 'graph-less' })).toBeFalsy()
  await ui.press({ key: 'graph-more' })
  expect(await ui.find({ key: `commit-${many[129]!.sha}` })).toBeTruthy()
  await ui.unmount()
})

test('a cut graph label shows its full name in the commit card', async ($, on) => {
  const long = 'work/modelos-documentos-whatsapp-da-sprint-dois'
  const cutSnap: Snapshot = {
    ...SNAP,
    graph: { ...SNAP.graph, rows: SNAP.graph.rows.map((r, i) => (i === 0 ? { ...r, refs: [long] } : r)) },
    chats: [{ ...SNAP.chats[0]!, name: '🧾 Pondo modelos de mensagem nos documentos' }],
  }
  on('state.get', ((_: unknown, e: { key: string }, next: (e: never) => unknown) =>
    e.key === 'snapshot' ? { value: { value: { shape: 'snap-4', value: cutSnap }, version: 1 } } : next(e as never)) as never)
  const ui = await $.ui.mount({ ...PANE, surface: 'vscode' })
  expect(await ui.find({ type: 'Text', text: /Cut names:/ })).toBeFalsy()
  expect((await ui.find({ type: 'Text', text: /^aaa1111 / }))?.text).toContain(' work/modelos-documentos-whatsapp-… ')
  await ui.press({ key: 'commit-aaa1111000' })
  expect(await ui.find({ type: 'Text', text: new RegExp(`^Tip of: ${long}$`) })).toBeTruthy()
  expect(await ui.find({ type: 'Text', text: /Pondo modelos de mensagem nos documentos — Try the cache · made by the chat$/ })).toBeTruthy()
  await ui.unmount()
})

test('marks the commit each publication runs and what is not published yet', async ($, on) => {
  const pub = { image: null, outside: 0, waitingCode: 1, when: '3 hours ago' }
  const published: Snapshot = {
    ...SNAP,
    publications: [
      { ...pub, key: 'pilot', label: 'Pilot', sha: 'abc1234000', short: 'abc1234', image: 'main-abc1234', source: 'commit', by: 'fff0000', waiting: 2 },
      { ...pub, key: 'version', label: 'v1.0.0', sha: 'old0000', short: 'old0000', source: 'version', by: 'v1.0.0', waiting: 9 },
    ],
    graph: {
      ...SNAP.graph,
      rows: SNAP.graph.rows.map(r => ({ ...r, live: r.short === 'abc1234' ? ['pilot'] : [], unpublished: r.short !== 'abc1234' })),
    },
    merged: [
      { ...SNAP.branches[0]!, name: 'feat/in', merged: true, publishedIn: ['pilot'] },
      { ...SNAP.branches[0]!, name: 'feat/waiting', merged: true, publishedIn: [] },
    ],
  }
  on('state.get', ((_: unknown, e: { key: string }, next: (e: never) => unknown) =>
    e.key === 'snapshot' ? { value: { value: { shape: 'snap-4', value: published }, version: 1 } } : seed('en')(_, e, next)) as never)

  const ui = await $.ui.mount({ ...PANE, surface: 'vscode' })
  const pilot = (await ui.find({ type: 'Text', text: /🚀 Pilot · main-abc1234/ }))?.text ?? ''
  expect(pilot).toContain('2 commit(s) of main not there yet, 1 beyond docs')
  expect(pilot).toContain('recorded in fff0000')
  expect(pilot).not.toContain('further down')
  expect((await ui.find({ type: 'Text', text: /🏷 v1\.0\.0/ }))?.text).toContain('further down than this graph goes')
  expect((await ui.find({ type: 'Text', text: /^abc1234 / }))?.text).toContain(' 🚀 Pilot  main ')
  expect((await ui.findAll({ type: 'Svg' })).filter(x => String(x.props.source).includes('fill="#f59e0b"')).length).toBe(2)
  await ui.press({ key: 'commit-bbb2222000' })
  expect(await ui.find({ type: 'Text', text: /^Not in Pilot yet$/ })).toBeTruthy()
  await ui.press({ key: 'merged' })
  expect((await ui.find({ type: 'Text', text: /✓ feat\/in/ }))?.text).toContain('🚀 in Pilot')
  expect((await ui.find({ type: 'Text', text: /✓ feat\/waiting/ }))?.text).toContain('⏳ not in Pilot yet')
  await ui.unmount()

  const term = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await term.find({ type: 'Text', text: /abc1234 \[🚀 Pilot\] \(main\)/ })).toBeTruthy()
  await term.unmount()
})

test('plain-language titles: Claude Haiku writes them for the commits that have none', async ($, on) => {
  on('state.get', seed('en') as never)
  on('session.root', () => ({ value: '/repo' }) as never)
  on('store.get', () => ({ value: null, version: 0 }) as never)
  let kept: unknown = null
  on('store.set', (_$, e) => {
    kept = (e as { value: unknown }).value
    return { value: undefined } as never
  })
  on('process.run', async (_$, e) => {
    if (e.argv[0] === 'git') return ran('/repo/.git\n')
    expect(e.argv).toContain('titles')
    expect(e.argv).toContain('bbb2222000')
    expect(e.argv).not.toContain('aaa1111000')
    return ran({ ok: true, shas: ['bbb2222000', 'abc1234000'], context: '- bbb2222000: wip' })
  })
  on('model.complete', async () =>
    ({ value: { isAnswered: true, text: JSON.stringify({ titles: [{ sha: 'bbb2222', text: 'Cache keeps the last search · fast' }] }), usage: { input_tokens: 1, output_tokens: 1 } } }) as never,
  )
  const ui = await $.ui.mount({ ...PANE, surface: 'vscode' })
  await ui.press({ key: 'titles' })
  expect(await until(async () => ((await ui.find({ type: 'Text', text: /^bbb2222 .*✦ Cache keeps the last search — fast/ })) ? true : null))).toBe(true)
  expect(await until(async () => kept)).toEqual({ bbb2222000: 'Cache keeps the last search — fast' })
  expect((await ui.find({ key: 'titles' }))?.props.label).toBe('Plain-language titles (1)')
  await ui.unmount()
})

test('every open chat shows a moving mark, how long, and a card with what it is doing', async ($, on) => {
  const now = 10_000_000
  const withAgents: Snapshot = {
    ...SNAP,
    agents: [
      { sessionId: 'w1', emoji: '🎸', title: 'Pondo modelos', project: 'anestesio', state: 'permission', since: now - 3 * 60_000, doing: 'quer rodando git push', subagents: 0, story: null, isSelf: false },
      { sessionId: 'w2', emoji: '🪴', title: 'Radar', project: 'anestesio', state: 'working', since: now - 12 * 60_000, doing: 'Roda os testes', subagents: 2, story: 'Indicador animado', isSelf: true },
      { sessionId: 'w3', emoji: '🍋', title: 'Outro', project: 'articula-core', state: 'idle', since: now - 2 * 3_600_000, doing: null, subagents: 0, story: null, isSelf: false },
    ],
  }
  on('clock.now', () => ({ value: now }) as never)
  on('state.get', ((_: unknown, e: { key: string }, next: (e: never) => unknown) =>
    e.key === 'snapshot' ? { value: { value: { shape: 'snap-4', value: withAgents }, version: 1 } } : seed('pt')(_, e, next)) as never)
  const ui = await $.ui.mount({ ...PANE, surface: 'vscode' })
  expect(await ui.find({ type: 'Text', text: /^Chats: 1 trabalhando · 1 esperando você · 1 parados$/ })).toBeTruthy()
  expect((await ui.find({ key: 'agent-open-w1' }))?.props.label).toBe('🎸 3 min')
  expect((await ui.find({ key: 'agent-open-w3' }))?.props.label).toBe('🍋 2h')
  // Longest running first, whatever the state: 2h, then 12 min, then 3 min.
  const chips = (await ui.findAll({ type: 'Button' })).map(b => String(b.key ?? '')).filter(k => k.startsWith('agent-open-'))
  expect(chips).toEqual(['agent-open-w3', 'agent-open-w2', 'agent-open-w1'])
  const icons = (await ui.findAll({ type: 'Svg' })).map(x => String(x.props.source))
  expect(icons.some(x => x.includes('animateTransform'))).toBe(true)
  expect(icons.some(x => x.includes('>!</text>'))).toBe(true)
  await ui.press({ key: 'agent-open-w2' })
  expect(await ui.find({ type: 'Text', text: /^Trabalhando há 12 min$/ })).toBeTruthy()
  expect(await ui.find({ type: 'Text', text: /^Agora: Roda os testes$/ })).toBeTruthy()
  expect(await ui.find({ type: 'Text', text: /^2 subagente\(s\) rodando$/ })).toBeTruthy()
  await ui.press({ key: 'agent-open-w1' })
  expect(await ui.find({ type: 'Text', text: /^Esperando a sua permissão há 3 min$/ })).toBeTruthy()
  await ui.press({ key: 'agent-close-w1' })
  expect(await ui.find({ type: 'Text', text: /^Esperando a sua permissão/ })).toBeFalsy()
  await ui.unmount()

  const term = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect((await term.find({ key: 'agent-open-w1' }))?.props.label).toBe('! 🎸 3 min')
  await term.unmount()
})

test('span says how long, short', () => {
  expect(span(45_000)).toBe('45 s')
  expect(span(12 * 60_000)).toBe('12 min')
  expect(span(125 * 60_000)).toBe('2h 5m')
  expect(span(3 * 86_400_000)).toBe('3d')
  expect(agentIcon('idle')).not.toContain('animate')
})

test('a merge commit says which branch it brought into which', async () => {
  expect(mergeParts("Merge branch 'work/a' into main")).toEqual({ from: 'work/a', into: 'main' })
  expect(mergeParts('Merge pull request #4 from me/feat')).toEqual({ from: 'me/feat', into: null })
  expect(mergeParts('merge(main → work/v340-s10-remedios): s7 e s8')).toEqual({ from: 'main', into: 'work/v340-s10-remedios' })
  expect(mergeParts('merge main em work/modelos-mensagens (e2e)')).toEqual({ from: 'main', into: 'work/modelos-mensagens' })
  expect(mergeParts('feat: nothing merged')).toEqual({ from: null, into: null })
})

const composeIn = async ($: never, on: never, isRepo: boolean, id = 'commit-titles') => {
  const o = on as unknown as (event: string, hook: (...a: unknown[]) => unknown) => void
  o('session.root', () => ({ value: '/repo' }))
  o('process.run', async () => ({ value: { exitCode: isRepo ? 0 : 128, stdout: isRepo ? 'true\n' : '', stderr: '' } }))
  o('prompt.compose', () => ({ sections: [{ id: 'core', text: 'core', scope: 'shared' }] }))
  const composed = await ($ as unknown as { prompt: { compose: (i: unknown) => Promise<{ sections: { id: string; text: string }[] }> } }).prompt.compose({
    model: 'claude-opus-5-5', promptModel: 'claude-opus-5-5', surfaces: ['vscode'], tools: ['Bash'], outputStyle: null, traits: [],
  })
  return composed.sections.find(x => x.id === `my-merge-radar:${id}`)
}

test('asks for commit titles that start in plain language, in a Git repository', async ($, on) => {
  const section = await composeIn($ as never, on as never, true)
  expect(section?.text).toContain(' · ')
  expect(section?.text).toContain('plain-language sentence')
})

test('asks nothing about commits outside Git', async ($, on) => {
  expect(await composeIn($ as never, on as never, false)).toBeUndefined()
})

test('asks nothing about commits when commitTitles is off', { options: { commitTitles: false } }, async ($, on) => {
  expect(await composeIn($ as never, on as never, true)).toBeUndefined()
})

test('asks for the closing card, without authorizing a push, by default', async ($, on) => {
  const section = await composeIn($ as never, on as never, true, 'chat-closing')
  expect(section?.text).toContain('YOU CAN CLOSE THIS CHAT')
  expect(section?.text).toContain('does not authorize a commit, merge or push')
  expect(section?.text).not.toContain('Fetch and push')
})

test('the closing card recommends the next step, what can wait and what can be dropped', async ($, on) => {
  const section = await composeIn($ as never, on as never, true, 'chat-closing')
  expect(section?.text).toContain('🧭 **Next step:**')
  expect(section?.text).toContain('⏸️ **Can wait:**')
  expect(section?.text).toContain('🗑️ **Can drop:**')
  expect(section?.text).toContain('never invent work')
})

test('chatClosing push also asks for the commit, merge and push, but never a deploy', { options: { chatClosing: 'push' } }, async ($, on) => {
  const section = await composeIn($ as never, on as never, true, 'chat-closing')
  expect(section?.text).toContain('Fetch and push the main branch, never with force')
  expect(section?.text).toContain('does not authorize a deploy')
  expect(section?.text).toContain('YOU CAN CLOSE THIS CHAT')
})

test('asks for no closing card when chatClosing is off', { options: { chatClosing: 'off' } }, async ($, on) => {
  expect(await composeIn($ as never, on as never, true, 'chat-closing')).toBeUndefined()
})

test('the closing card does not depend on commitTitles', { options: { commitTitles: false } }, async ($, on) => {
  expect(await composeIn($ as never, on as never, true, 'chat-closing')).toBeTruthy()
})

test('asks for no closing card outside Git', async ($, on) => {
  expect(await composeIn($ as never, on as never, false, 'chat-closing')).toBeUndefined()
})

const startWith = async ($: never, on: never, isRepo: boolean, commands: string[] = []) => {
  const opened: string[] = []
  const o = on as unknown as (event: string, hook: (...a: unknown[]) => unknown) => void
  o('session.root', () => ({ value: '/repo' }))
  o('env.get', () => ({ value: undefined }))
  o('store.get', () => ({ value: null, version: 0 }))
  o('command.register', (_$: unknown, e: unknown) => {
    commands.push(`${(e as { name: string }).name}: ${(e as { description: string }).description}`)
    return { value: { command: 'my-merge-radar' } }
  })
  o('clock.every', () => ({ value: { cancel() {} } }))
  o('process.run', async (_$: unknown, e: unknown) => {
    const argv = (e as { argv: string[] }).argv
    if (argv.includes('--is-inside-work-tree')) return { value: { exitCode: isRepo ? 0 : 128, stdout: isRepo ? 'true\n' : '', stderr: '' } }
    return { value: { exitCode: 1, stdout: '', stderr: 'not in test' } }
  })
  o('ui.open', (_$: unknown, e: unknown) => {
    opened.push((e as { id: string }).id)
    return { value: { isPlaced: true } }
  })
  o('session.start', (_: unknown, e: unknown) => ({ cwd: (e as { cwd: string }).cwd }))
  await ($ as unknown as { session: { start: (i: unknown) => Promise<unknown> } }).session.start({ cwd: '/repo', surface: 'vscode', isInteractive: true })
  await new Promise(r => setTimeout(r, 20))
  return opened
}

test('opens the pane by itself in a Git repository', async ($, on) => {
  expect(await startWith($ as never, on as never, true)).toContain('my-merge-radar')
})

test('stays closed outside Git', async ($, on) => {
  expect(await startWith($ as never, on as never, false)).toEqual([])
})

test('stays closed when autoOpen is off', { options: { autoOpen: false } }, async ($, on) => {
  expect(await startWith($ as never, on as never, true)).toEqual([])
})

// Session start with Claude Code set to Portuguese: what the commands and the band's tool came out in.
const startIn = async ($: never, on: never) => {
  const commands: string[] = []
  const tools: { title: string; description: string }[] = []
  const o = on as unknown as (event: string, hook: (...a: unknown[]) => unknown) => void
  o('settings.read', () => ({ value: { language: 'Português' } }))
  o('tool.register', (_$: unknown, e: unknown) => {
    tools.push(e as { title: string; description: string })
    return { value: { name: 'mission_update' } }
  })
  await startWith($, on, false, commands)
  return { commands, tools }
}

test('speaks English by default, even when Claude Code speaks Portuguese', async ($, on) => {
  const { commands, tools } = await startIn($ as never, on as never)
  expect(commands).toContain('my-merge-radar: Open the merge radar: branches, commits, conversations, sprint and what is safe to merge')
  expect(commands.some(c => c.startsWith('title: '))).toBe(true)
  expect(commands.some(c => c.startsWith('titulo: '))).toBe(false)
  expect(tools[0]?.title).toBe('Chat mission')
  expect(tools[0]?.description).toContain("Updates this chat's mission band")
})

test('the language option switches the pane and the band to Portuguese', { options: { language: 'pt' } }, async ($, on) => {
  const { commands, tools } = await startIn($ as never, on as never)
  expect(commands.some(c => c.startsWith('titulo: '))).toBe(true)
  expect(commands.some(c => c.startsWith('my-merge-radar: Abre o radar de merge'))).toBe(true)
  expect(commands.some(c => c.startsWith('title: '))).toBe(false)
  expect(tools[0]?.title).toBe('Missão do chat')
  expect(tools[0]?.description).toContain('Atualiza a faixa da missão')
})

test('on auto, it follows Claude Code language setting', { options: { language: 'auto' } }, async ($, on) => {
  const { tools } = await startIn($ as never, on as never)
  expect(tools[0]?.title).toBe('Missão do chat')
})
