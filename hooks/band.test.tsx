import { expect, test } from 'claude-code/testing'

import { describe } from './activity'
import { POOL, leadingEmoji, norm, resolve, stripEmoji } from './emoji'
import { ago } from './band'

// The band's own tests speak Portuguese; the English ones say so.
const PT = { options: { language: 'pt' } }

const BAND = {
  plugin: 'my-merge-radar',
  component: 'AbovePrompt',
  requestId: 'band',
  props: {
    hasSurvey: false,
    isCollapsed: false,
    isWorking: false,
    maxRows: 10,
    bodyColumns: 80,
    scroll: { offset: 0, bodyRows: 9 },
    view: {},
  },
} as const

const MISSION = {
  feature: 'V6-006 Cascata de configuração',
  sprint: 'v6 · S2',
  summary: 'Resolver configuração da nota por município e serviço.',
  emblem: '🧾',
  stories: [
    { id: 'S1', title: 'Regra por município', status: 'done' },
    { id: 'S2', title: 'Tela do contador', detail: 'só contador edita', status: 'doing' },
    { id: 'S3', title: 'Snapshot na nota', status: 'todo' },
  ],
}

test('a missão gravada pela ferramenta aparece na faixa, em todo surface', PT, async ($, on) => {
  const written: { path: string; text: string }[] = []
  on('env.get', () => ({ value: '/home/r' }) as never)
  on('clock.every', () => ({ value: undefined }) as never)
  on('session.id', () => ({ value: 'abc-123' }) as never)
  on('session.root', () => ({ value: '/repo' }) as never)
  on('fs.write', (_$, e) => {
    written.push(e as unknown as { path: string; text: string })
    return { value: undefined } as never
  })
  on('tool.register', () => ({ value: { name: 'mission_update' } }) as never)
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('clock.now', () => ({ value: 1 }) as never)

  await $.session.start({ cwd: '/', surface: 'vscode', isInteractive: true })
  const ran = await ($.tool as unknown as { run: (i: unknown) => Promise<unknown> }).run({ tool: 'mcp__my-merge-radar__mission_update', ...MISSION } as never)
  expect(JSON.stringify(ran)).toContain('1/3')
  expect(written[0]?.path).toBe('/home/r/.claude/mission-band/sessions/abc-123.json')
  const card = JSON.parse(written[0]?.text ?? '{}')
  expect(card.feature).toBe(MISSION.feature)
  expect(card.cwd).toBe('/repo')
  expect(card.stories.length).toBe(3)

  for (const surface of ['terminal', 'desktop', 'vscode', 'mobile'] as const) {
    const ui = await $.ui.mount({ ...BAND, surface })
    expect((await ui.find({ type: 'Text', text: /V6-006/ }))?.text).toContain('V6-006')
    expect((await ui.find({ type: 'Text', text: /1\/3/ }))?.text).toContain('1/3')
    expect((await ui.find({ type: 'Text', text: /só contador edita/ }))?.text).toContain('S2')
    // Fechada: o título inteiro numa linha; na de baixo, os quadrados e o resumo cortado.
    expect((await ui.find({ type: 'Text', text: /^Resolver configuração/ }))?.props.wrap).toBe('truncate-end')
    expect(await ui.find({ type: 'Text', text: /agora:/ })).toBeFalsy()
    // Sem o radar ter visto este chat, o contorno fica na cor neutra.
    expect((await ui.find({ key: 'mission' }))?.props.borderColor).toBe('promptBorder')
    await ui.press({ key: 'expand' } as never)
    expect((await ui.findAll({ type: 'Text', text: /^Resolver configuração/ })).some(t => t.props.wrap === 'wrap')).toBe(true)
    expect((await ui.find({ type: 'Text', text: /agora:/ }))?.text).toContain('Tela do contador')
    await ui.press({ key: 'expand' } as never)
    await ui.unmount()
  }
})

test('o contorno da faixa tem a cor deste chat no radar', PT, async ($, on) => {
  const stored = { shape: 'mission-3', value: { ...MISSION, ref: '—', source: '', updatedAt: 0 } }
  const snap = { shape: 'snap-4', value: { chats: [{ sessionId: 'x', isSelf: false, color: 0 }, { sessionId: 'abc-123', isSelf: true, color: 2 }] } }
  on('state.get', ((_: unknown, e: { key: string }) =>
    e.key === 'mission' ? { value: { value: stored, version: 1 } }
    : e.key === 'snapshot' ? { value: { value: snap, version: 1 } }
    : { value: { value: undefined, version: 0 } }) as never)
  on('clock.now', () => ({ value: 1 }) as never)
  const ui = await $.ui.mount({ ...BAND, surface: 'vscode' })
  const box = await ui.find({ key: 'mission' })
  expect(box?.props.borderStyle).toBe('round')
  expect(box?.props.borderColor).toBe('#f08c00')
  await ui.unmount()
})

test('sem missão, a faixa fica vazia', PT, async ($, on) => {
  on('state.get', () => ({ value: { value: null, version: 0 } }) as never)
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>engine</Text>
  })
  const ui = await $.ui.mount({ ...BAND, surface: 'vscode' })
  expect((await ui.find({ type: 'Text', text: /engine/ }))?.text).toBe('engine')
  await ui.unmount()
})

test('clicar num quadrado mostra a story que ele representa', PT, async ($, on) => {
  on('clock.now', () => ({ value: 1 }) as never)
  on('tool.register', () => ({ value: { name: 'mission_update' } }) as never)
  on('clock.every', () => ({ value: undefined }) as never)
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  await $.session.start({ cwd: '/', surface: 'vscode', isInteractive: true })
  await ($.tool as unknown as { run: (i: unknown) => Promise<unknown> }).run({ tool: 'mcp__my-merge-radar__mission_update', ...MISSION } as never)
  const ui = await $.ui.mount({ ...BAND, surface: 'vscode' })
  expect((await ui.find({ key: 'sqb-S3' }))?.props.label).toBe('S3 · a fazer')
  await ui.press({ key: 'sqb-S3' } as never)
  const shown = await ui.find({ type: 'Text', text: /^S3 · a fazer — Snapshot na nota$/ })
  expect(shown).toBeTruthy()
  await ui.press({ key: 'sqb-S3' } as never)
  await ui.unmount()
})

test('grava o que o chat está fazendo, quando espera o usuário e quando parou', PT, async ($, on) => {
  const written: Record<string, unknown>[] = []
  let clock = 1_000
  on('env.get', () => ({ value: '/home/r' }) as never)
  on('session.id', () => ({ value: 'abc-123' }) as never)
  on('clock.now', () => ({ value: clock }) as never)
  on('clock.every', () => ({ value: undefined }) as never)
  on('fs.write', (_$, e) => {
    const w = e as unknown as { path: string; text: string }
    if (w.path.includes('/activity/')) written.push({ path: w.path, ...JSON.parse(w.text) })
    return { value: undefined } as never
  })
  on('fs.list', () => ({ value: [] }) as never)
  on('tool.run', () => ({ result: 'ok' }) as never)
  on('classic.UserPromptSubmit', () => ({}) as never)
  on('classic.PermissionRequest', () => ({}) as never)
  on('classic.Stop', () => ({}) as never)

  await $.classic.UserPromptSubmit({ prompt: 'faz' } as never)
  expect(written.at(-1)).toMatchObject({ path: '/home/r/.claude/mission-band/activity/abc-123.json', state: 'working', doing: 'lendo o seu pedido' })
  clock = 61_000
  await $.tool.call({ tool: 'Bash', command: 'npm test', description: 'Roda os testes' } as never)
  expect(written.some(w => w.state === 'working' && w.doing === 'Roda os testes' && w.since === new Date(1_000).toISOString())).toBe(true)
  await $.classic.PermissionRequest({ tool_name: 'Bash', tool_input: { command: 'git push' } } as never)
  expect(written.at(-1)).toMatchObject({ state: 'permission', doing: 'quer rodando git push', since: new Date(61_000).toISOString() })
  clock = 90_000
  await $.classic.Stop({ stop_hook_active: false } as never)
  expect(written.at(-1)).toMatchObject({ state: 'idle', since: new Date(90_000).toISOString() })
})

test('descreve a ferramenta em português', () => {
  expect(describe('Edit', { file_path: '/a/b/register.tsx' }, 'pt')).toBe('editando register.tsx')
  expect(describe('AskUserQuestion', { questions: [{ question: 'Qual caminho?' }] }, 'pt')).toBe('Qual caminho?')
  expect(describe('mcp__claude-artifacts__publish_files', {}, 'pt')).toBe('usando claude-artifacts · publish_files')
})

test('ago escreve o tempo desde a atualização', async () => {
  expect(ago(10_000, 'pt')).toBe('agora')
  expect(ago(5 * 60_000, 'pt')).toBe('há 5 min')
  expect(ago(2 * 3_600_000, 'pt')).toBe('há 2h')
  expect(ago(3 * 86_400_000, 'pt')).toBe('há 3d')
})

test('3 turnos de trabalho sem atualizar: lembrete ao modelo e aviso na faixa', PT, async ($, on) => {
  let clock = 1
  const sent: string[][] = []
  on('tool.register', () => ({ value: { name: 'mission_update' } }) as never)
  on('clock.every', () => ({ value: undefined }) as never)
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('clock.now', () => ({ value: clock }) as never)
  on('tool.call', () => ({ result: 'ok' }) as never)
  on('turn.complete', () => ({ text: '' }) as never)
  on('prompt.submit', (_$, e) => {
    sent.push([...((e as unknown as { context?: string[] }).context ?? [])])
    return { text: 'x' } as never
  })

  await $.session.start({ cwd: '/', surface: 'vscode', isInteractive: true })
  await ($.tool as unknown as { run: (i: unknown) => Promise<unknown> }).run({ tool: 'mcp__my-merge-radar__mission_update', ...MISSION } as never)

  for (let i = 0; i < 3; i++) {
    await $.prompt.submit({ text: 'segue' } as never)
    await $.tool.call({ tool: 'Bash', command: 'ls' } as never)
    await ($ as unknown as { turn: { complete: (i: unknown) => Promise<unknown> } }).turn.complete({ reason: 'answer' })
  }
  await $.prompt.submit({ text: 'segue' } as never)

  expect(sent.slice(0, 3).every(c => c.length === 0)).toBe(true)
  expect(sent[3]?.join(' ')).toContain('3 turnos')

  clock = 1 + 2 * 3_600_000
  const ui = await $.ui.mount({ ...BAND, surface: 'vscode' })
  expect((await ui.find({ type: 'Text', text: /desatualizada/ }))?.text).toContain('há 2h')
  await ui.unmount()
})

test('o título do chat vira emoji + feature depois que a missão abre', PT, async ($, on) => {
  on('tool.register', () => ({ value: { name: 'mission_update' } }) as never)
  on('clock.every', () => ({ value: undefined }) as never)
  on('clock.now', () => ({ value: 1 }) as never)
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('classic.UserPromptSubmit', () => ({}) as never)

  await $.session.start({ cwd: '/', surface: 'vscode', isInteractive: true })
  const before = await $.classic.UserPromptSubmit({ prompt: 'oi' } as never)
  expect((before as { sessionTitle?: string }).sessionTitle).toBeUndefined()

  await ($.tool as unknown as { run: (i: unknown) => Promise<unknown> }).run({ tool: 'mcp__my-merge-radar__mission_update', ...MISSION } as never)
  const after = await $.classic.UserPromptSubmit({ prompt: 'segue' } as never)
  expect((after as { sessionTitle?: string }).sessionTitle).toBe('🧾 V6-006 Cascata de configuração')
})

test('o título sugerido aparece na faixa; o do usuário vence, pelo ✏️ ou por /titulo', PT, async ($, on) => {
  on('clock.now', () => ({ value: 1 }) as never)
  on('tool.register', () => ({ value: { name: 'mission_update' } }) as never)
  on('command.register', () => ({ value: undefined }) as never)
  on('clock.every', () => ({ value: undefined }) as never)
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('classic.UserPromptSubmit', () => ({}) as never)
  await $.session.start({ cwd: '/', surface: 'vscode', isInteractive: true })
  await ($.tool as unknown as { run: (i: unknown) => Promise<unknown> }).run({
    tool: 'mcp__my-merge-radar__mission_update',
    ...MISSION,
    title: 'Configurando a nota por cidade',
  } as never)

  let ui = await $.ui.mount({ ...BAND, surface: 'vscode' })
  await ui.press({ key: 'expand' } as never)
  // O título fica inteiro na primeira linha; aberta, o nome técnico vem na linha de detalhes.
  expect((await ui.find({ type: 'Text', text: /Configurando/ }))?.text).toContain('Configurando a nota por cidade')
  expect((await ui.find({ type: 'Text', text: /^V6-006 Cascata.*v6 · S2/ }))?.text).toContain('V6-006 Cascata')
  await ui.press({ key: 'edit' } as never)
  await ui.unmount()

  ui = await $.ui.mount({ ...BAND, surface: 'vscode' })
  await ui.input({ key: 'title', text: 'Editando configurações via XML' })
  await ui.unmount()
  ui = await $.ui.mount({ ...BAND, surface: 'vscode' })
  expect((await ui.find({ type: 'Text', text: /XML/ }))?.text).toContain('Editando configurações via XML')
  await ui.unmount()
  const titled = await $.classic.UserPromptSubmit({ prompt: 'segue' } as never)
  expect((titled as { sessionTitle?: string }).sessionTitle).toBe('🧾 Editando configurações via XML')

  const cleared = await $.command.run({ command: 'titulo', args: '' } as never)
  expect(JSON.stringify(cleared)).toContain('sugerido')
  const term = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect((await term.find({ type: 'Text', text: /Configurando/ }))?.text).toContain('Configurando a nota por cidade')
  await term.unmount()
})

test('com fontes declaradas no projeto, ref e source são conferidos', PT, async ($, on) => {
  const files: Record<string, string> = {
    '/repo/.claude/mission-band.json': JSON.stringify({ sources: ['docs/plan.md', 'docs/plans/'] }),
    '/repo/docs/plan.md': '## Cascata\nPor decisão (V6-006), a cascata entra na v6.',
    '/repo/docs/plans/a.md': 'Plano do painel V6-007.',
  }
  on('session.root', () => ({ value: '/repo' }) as never)
  on('clock.now', () => ({ value: 1 }) as never)
  on('fs.read', (_$, e) => {
    const path = (e as unknown as { path: string }).path
    if (path in files) return { value: files[path] } as never
    throw new Error(`ENOENT ${path}`)
  })
  on('fs.list', () => ({ value: [{ name: 'a.md', kind: 'file', size: 1, mtimeMs: 0, isLink: false }] }) as never)
  const run = (input: object) =>
    ($.tool as unknown as { run: (i: unknown) => Promise<unknown> }).run({ tool: 'mcp__my-merge-radar__mission_update', ...MISSION, ...input } as never)

  expect(JSON.stringify(await run({}))).toContain('informe ref')
  expect(JSON.stringify(await run({ ref: 'V6-999' }))).toContain('não aparece')
  expect(JSON.stringify(await run({ ref: 'V6-006', source: 'docs/outro.md' }))).toContain('não está entre as fontes')
  expect(JSON.stringify(await run({ ref: 'V6-007' }))).toContain('Faixa atualizada')
  expect(JSON.stringify(await run({ ref: '—' }))).toContain('Faixa atualizada')
  expect(JSON.stringify(await run({ ref: 'V6-006', source: 'docs/plan.md#cascata' }))).toContain('Faixa atualizada')

  const ui = await $.ui.mount({ ...BAND, surface: 'vscode' })
  await ui.press({ key: 'expand' } as never)
  expect((await ui.find({ type: 'Text', text: /V6-006 Cascata/ }))?.text).toContain('V6-006 Cascata')
  expect((await ui.find({ type: 'Text', text: /📄/ }))?.text).toContain('📄 docs/plan.md')
  await ui.unmount()
})

test('o botão Radar abre o painel do my-merge-radar', PT, async ($, on) => {
  const ran: string[] = []
  on('clock.now', () => ({ value: 1 }) as never)
  on('command.run', (_$, e) => {
    ran.push((e as unknown as { command: string }).command)
    return { text: 'ok' } as never
  })
  await ($.tool as unknown as { run: (i: unknown) => Promise<unknown> }).run({ tool: 'mcp__my-merge-radar__mission_update', ...MISSION } as never)
  for (const surface of ['terminal', 'vscode'] as const) {
    const ui = await $.ui.mount({ ...BAND, surface })
    await ui.press({ key: 'radar' } as never)
    await ui.unmount()
  }
  expect(ran).toEqual(['my-merge-radar', 'my-merge-radar'])
})

test('emoji de identificação: quem chegou antes fica, o outro ganha um livre', async () => {
  const got = resolve([
    { id: 'b', emoji: '📜', since: 20 },
    { id: 'a', emoji: '📜', since: 10 },
    { id: 'c', emoji: '', since: 5 },
    { id: 'd', emoji: '⚡️', since: 30 },
    { id: 'e', emoji: '⚡', since: 40 },
  ])
  expect(got.get('a')).toBe('📜')
  expect(got.get('d')).toBe('⚡️')
  const all = [...got.values()].map(norm)
  expect(new Set(all).size).toBe(5)
  expect(POOL).toContain(got.get('b'))
  expect(POOL).toContain(got.get('c'))
  expect(POOL).toContain(got.get('e'))
  // A mesma resposta que o collect.py do my-merge-radar dá (chat_emojis): as duas regras andam juntas.
  expect([got.get('b'), got.get('c'), got.get('e')].join(' ')).toBe('📦 🧲 🧪')
})

test('emoji que abre o título', async () => {
  expect(leadingEmoji('📜 Construindo a tela')).toBe('📜')
  expect(leadingEmoji('🏷️ Dando emojis')).toBe('🏷️')
  expect(leadingEmoji('Emojis de identificação')).toBe('')
  expect(leadingEmoji('— traço')).toBe('')
  expect(stripEmoji('📜 Construindo a tela')).toBe('Construindo a tela')
  expect(stripEmoji('Sem emoji')).toBe('Sem emoji')
})

test('mission_update não repete o emoji de outro chat aberto', PT, async ($, on) => {
  const written: { path: string; text: string }[] = []
  const files: Record<string, string> = {
    '/home/r/.claude/sessions/11.json': JSON.stringify({ pid: 11, sessionId: 'other', name: '🧾 Outro chat', nameSince: 5 }),
    '/home/r/.claude/sessions/22.json': JSON.stringify({ pid: 22, sessionId: 'abc-123', name: 'Este chat', nameSince: 9 }),
    '/home/r/.claude/sessions/33.json': JSON.stringify({ pid: 33, sessionId: 'dead', name: '🦊 Fechado', nameSince: 1 }),
  }
  on('env.get', () => ({ value: '/home/r' }) as never)
  on('clock.every', () => ({ value: undefined }) as never)
  on('session.id', () => ({ value: 'abc-123' }) as never)
  on('session.root', () => ({ value: '/repo' }) as never)
  on('fs.list', () => ({ value: ['11.json', '22.json', '33.json', '11.abc.key'].map(name => ({ name, kind: 'file' })) }) as never)
  on('fs.read', (_$, e) => {
    const path = (e as unknown as { path: string }).path
    if (files[path] === undefined) throw new Error('ENOENT')
    return { value: files[path] } as never
  })
  on('process.run', () => ({ value: { exitCode: 0, stdout: '11\n22\n', stderr: '' } }) as never)
  on('fs.write', (_$, e) => {
    written.push(e as unknown as { path: string; text: string })
    return { value: undefined } as never
  })
  on('tool.register', () => ({ value: { name: 'mission_update' } }) as never)
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('clock.now', () => ({ value: 100 }) as never)

  await $.session.start({ cwd: '/', surface: 'vscode', isInteractive: true })
  const ran = await ($.tool as unknown as { run: (i: unknown) => Promise<unknown> }).run({ tool: 'mcp__my-merge-radar__mission_update', ...MISSION } as never)
  const ident = written.find(w => w.path === '/home/r/.claude/mission-band/emoji/abc-123.json')
  const chosen = JSON.parse(ident?.text ?? '{}').emoji
  expect(chosen).not.toBe('🧾')
  expect(POOL).toContain(chosen)
  expect(JSON.stringify(ran)).toContain(chosen)
  const card = JSON.parse(written.find(w => w.path.endsWith('/sessions/abc-123.json'))?.text ?? '{}')
  expect(card.emblem).toBe(chosen)
})

test('in English by default: the band, the tool reply and the /title command', async ($, on) => {
  on('clock.now', () => ({ value: 1 }) as never)
  on('tool.register', () => ({ value: { name: 'mission_update' } }) as never)
  on('command.register', () => ({ value: undefined }) as never)
  on('clock.every', () => ({ value: undefined }) as never)
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  await $.session.start({ cwd: '/', surface: 'vscode', isInteractive: true })
  const ran = await ($.tool as unknown as { run: (i: unknown) => Promise<unknown> }).run({ tool: 'mcp__my-merge-radar__mission_update', ...MISSION } as never)
  expect(JSON.stringify(ran)).toContain('Band updated: 1/3 done.')
  const ui = await $.ui.mount({ ...BAND, surface: 'vscode' })
  expect((await ui.find({ key: 'sqb-S3' }))?.props.label).toBe('S3 · to do')
  expect((await ui.find({ key: 'expand' }))?.props.label).toBe('open the band')
  await ui.press({ key: 'expand' } as never)
  expect((await ui.find({ type: 'Text', text: /now:/ }))?.text).toContain('Tela do contador')
  await ui.unmount()
  const cleared = await $.command.run({ command: 'title', args: '' } as never)
  expect(JSON.stringify(cleared)).toContain('Band back to the title Claude suggested.')
})

test('describes the tool and the time in English', () => {
  expect(describe('Edit', { file_path: '/a/b/register.tsx' })).toBe('editing register.tsx')
  expect(describe('mcp__claude-artifacts__publish_files', {})).toBe('using claude-artifacts · publish_files')
  expect(ago(10_000)).toBe('now')
  expect(ago(5 * 60_000)).toBe('5 min ago')
  expect(ago(2 * 3_600_000)).toBe('2h ago')
})
