import { expect, test } from 'claude-code/testing'
import type { TestBody } from 'claude-code/testing'

import { describe } from './activity'
import { POOL, leadingEmoji, norm, resolve, stripEmoji } from './emoji'
import { ago, opening, storySquare } from './band'
import { colorOf } from './shared'

// The band's own tests speak Portuguese; the English ones say so.
const PT = { options: { language: 'pt' } }

const BAND = {
  plugin: 'my-radar',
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
  const ran = await ($.tool as unknown as { run: (i: unknown) => Promise<unknown> }).run({ tool: 'mcp__my-radar__mission_update', ...MISSION } as never)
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
    // Sem o radar ter visto este chat, o contorno tem a cor fixa tirada do id da conversa.
    expect((await ui.find({ key: 'mission' }))?.props.borderColor).toBe(colorOf('abc-123'))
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

// Um disco de mentira com os chats abertos e o que cada um gravou, para os testes de reabrir.
function disk(on: Parameters<TestBody>[1], files: Record<string, string>, session: { id: string }) {
  on('env.get', () => ({ value: '/home/r' }) as never)
  on('session.id', () => ({ value: session.id }) as never)
  on('session.root', () => ({ value: '/repo' }) as never)
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('classic.SessionStart', () => ({}) as never)
  on('classic.UserPromptSubmit', () => ({}) as never)
  on('clock.now', () => ({ value: 100 }) as never)
  on('clock.every', () => ({ value: undefined }) as never)
  on('tool.register', () => ({ value: { name: 'mission_update' } }) as never)
  on('command.register', () => ({ value: undefined }) as never)
  on('process.run', () => ({ value: { exitCode: 0, stdout: '22\n', stderr: '' } }) as never)
  on('fs.list', () => ({ value: [{ name: '22.json', kind: 'file' }] }) as never)
  on('fs.read', (_$, e) => {
    const path = (e as unknown as { path: string }).path
    if (files[path] === undefined) throw new Error('ENOENT')
    return { value: files[path] } as never
  })
  on('fs.write', (_$, e) => {
    const w = e as unknown as { path: string; text: string }
    files[w.path] = w.text
    return { value: undefined } as never
  })
}
const CHAT = (sessionId: string, name: string) => JSON.stringify({ pid: 22, sessionId, name, cwd: '/x/meu-app', startedAt: 5 })
const START = { cwd: '/', surface: 'vscode', isInteractive: true } as const

test('sem missão, a faixa mostra emoji, título, cor e que ainda não há etapas', PT, async ($, on) => {
  const files: Record<string, string> = { '/home/r/.claude/sessions/22.json': CHAT('abc-123', 'meu-app-a2') }
  disk(on, files, { id: 'abc-123' })
  await $.session.start(START)
  const empty = await $.ui.mount({ ...BAND, surface: 'vscode' })
  expect((await empty.find({ type: 'Text', text: /Chat sem título/ }))?.text).toContain('Chat sem título')
  await empty.unmount()

  const sent = await $.classic.UserPromptSubmit({ prompt: 'Corrige o login do app' } as never)
  const title = (sent as { sessionTitle?: string }).sessionTitle ?? ''
  expect(title).toMatch(/^\S+ Corrige o login do app$/)
  for (const surface of ['terminal', 'desktop', 'vscode', 'mobile'] as const) {
    const ui = await $.ui.mount({ ...BAND, surface })
    expect((await ui.find({ type: 'Text', text: /Corrige o login/ }))?.text).toBe(title)
    expect((await ui.find({ key: 'mission' }))?.props.borderColor).toBe(colorOf('abc-123'))
    expect(await ui.find({ type: 'Text', text: /nenhuma etapa registrada ainda/ })).toBeTruthy()
    expect(await ui.find({ key: 'edit' })).toBeTruthy()
    await ui.unmount()
  }
})

test('ao reabrir o chat, a faixa volta com título, emoji e quadrados; /clear começa outra', PT, async ($, on) => {
  const files: Record<string, string> = {
    '/home/r/.claude/sessions/22.json': CHAT('abc-123', '🦊 Título meu'),
    '/home/r/.claude/mission-band/emoji/abc-123.json': JSON.stringify({ sessionId: 'abc-123', emoji: '🦊', since: 7 }),
    '/home/r/.claude/mission-band/titles/abc-123.json': JSON.stringify({ sessionId: 'abc-123', title: 'Título meu' }),
    '/home/r/.claude/mission-band/sessions/abc-123.json': JSON.stringify({
      ...MISSION, schema: 1, sessionId: 'abc-123', title: 'Título meu', suggested: 'Sugerido pelo Claude', ref: '—', source: '',
      emblem: '🦊', updatedAt: new Date(50).toISOString(), staleTurns: 0,
    }),
  }
  const session = { id: 'abc-123' }
  disk(on, files, session)
  await $.session.start(START)
  let ui = await $.ui.mount({ ...BAND, surface: 'vscode' })
  expect((await ui.find({ type: 'Text', text: /Título meu/ }))?.text).toBe('🦊 Título meu')
  expect((await ui.find({ type: 'Text', text: /1\/3/ }))?.text).toContain('1/3')
  expect(await ui.find({ type: 'Svg', alt: 'S2 · em andamento' } as never)).toBeTruthy()
  await ui.unmount()
  // O emoji gravado não ganha data nova: quem chegou antes continua com ele.
  expect(JSON.parse(files['/home/r/.claude/mission-band/emoji/abc-123.json'] ?? '{}').since).toBe(7)

  // Sem título próprio, volta o sugerido, que também foi guardado.
  await $.command.run({ command: 'titulo', args: '' } as never)
  ui = await $.ui.mount({ ...BAND, surface: 'vscode' })
  expect(await ui.find({ type: 'Text', text: /Sugerido pelo Claude/ })).toBeTruthy()
  await ui.unmount()
  expect(JSON.parse(files['/home/r/.claude/mission-band/titles/abc-123.json'] ?? '{}').title).toBe('')

  session.id = 'nova'
  files['/home/r/.claude/sessions/22.json'] = CHAT('nova', 'meu-app-b3')
  await $.classic.SessionStart({ source: 'clear' } as never)
  ui = await $.ui.mount({ ...BAND, surface: 'vscode' })
  expect(await ui.find({ type: 'Text', text: /Sugerido pelo Claude/ })).toBeFalsy()
  expect(await ui.find({ type: 'Text', text: /nenhuma etapa registrada ainda/ })).toBeTruthy()
  await ui.unmount()
})

test('no VS Code, a faixa resumida vai junto da pergunta do Claude', PT, async ($, on) => {
  disk(on, {}, { id: 'abc-123' })
  await $.session.start(START)
  await ($.tool as unknown as { run: (i: unknown) => Promise<unknown> }).run({ tool: 'mcp__my-radar__mission_update', ...MISSION } as never)
  const ask = { plugin: 'my-radar', component: 'AskUserQuestion', requestId: 'q1', props: { tool: 'AskUserQuestion', questions: [] } } as const
  const ui = await $.ui.mount({ ...ask, surface: 'vscode' } as never)
  expect(await ui.find({ type: 'Text', text: /V6-006 Cascata/ })).toBeTruthy()
  expect((await ui.findAll({ type: 'Svg' })).map(x => x.props.alt)).toEqual(['S1 · feito', 'S2 · em andamento', 'S3 · a fazer'])
  await ui.unmount()
  // Onde a faixa não some, a pergunta fica como é.
  const term = await $.ui.mount({ ...ask, surface: 'terminal' } as never)
  expect(await term.find({ type: 'Text', text: /V6-006/ })).toBeFalsy()
  await term.unmount()
})

test('o começo do pedido vira título sem cortar palavra', () => {
  expect(opening('  Corrige\n o login ')).toBe('Corrige o login')
  expect(opening('<ide_opened_file>x</ide_opened_file> Edite o mod para que a faixa fique sempre visível na tela do chat')).toMatch(/^Edite o mod .*…$/)
  expect(opening('a'.repeat(80)).length).toBe(61)
})

test('clicar num quadrado mostra a story que ele representa', PT, async ($, on) => {
  on('clock.now', () => ({ value: 1 }) as never)
  on('tool.register', () => ({ value: { name: 'mission_update' } }) as never)
  on('clock.every', () => ({ value: undefined }) as never)
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  await $.session.start({ cwd: '/', surface: 'vscode', isInteractive: true })
  await ($.tool as unknown as { run: (i: unknown) => Promise<unknown> }).run({ tool: 'mcp__my-radar__mission_update', ...MISSION } as never)
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect((await ui.find({ key: 'sqb-S3' }))?.props.label).toBe('S3 · a fazer')
  await ui.press({ key: 'sqb-S3' } as never)
  const shown = await ui.find({ type: 'Text', text: /^S3 · a fazer — Snapshot na nota$/ })
  expect(shown).toBeTruthy()
  await ui.press({ key: 'sqb-S3' } as never)
  await ui.unmount()
})

// O VS Code e o celular desenham só o `label` de um Button: a etapa virava o texto "1 · feito".
test('no VS Code e no celular as etapas são quadrados: verde feito, amarelo animado, vazio a fazer', PT, async ($, on) => {
  on('clock.now', () => ({ value: 1 }) as never)
  await ($.tool as unknown as { run: (i: unknown) => Promise<unknown> }).run({ tool: 'mcp__my-radar__mission_update', ...MISSION } as never)
  for (const surface of ['vscode', 'mobile'] as const) {
    const ui = await $.ui.mount({ ...BAND, surface })
    const squares = await ui.findAll({ type: 'Svg' })
    expect(squares.map(s => s.props.source)).toEqual(['done', 'doing', 'todo'].map(s => storySquare(s as never)))
    expect(await ui.find({ key: 'sqb-S1' })).toBeFalsy()
    // Aberta, a faixa diz qual etapa é cada quadrado.
    await ui.press({ key: 'expand' } as never)
    expect((await ui.findAll({ type: 'Svg' })).length).toBe(6)
    expect(await ui.find({ type: 'Text', text: /^Snapshot na nota$/ })).toBeTruthy()
    await ui.press({ key: 'expand' } as never)
    await ui.unmount()
  }
  expect(storySquare('done')).toContain('fill="#22a55b"')
  expect(storySquare('done')).not.toContain('<animate')
  expect(storySquare('doing')).toContain('<animate')
  expect(storySquare('todo')).toContain('fill="none"')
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
  await ($.tool as unknown as { run: (i: unknown) => Promise<unknown> }).run({ tool: 'mcp__my-radar__mission_update', ...MISSION } as never)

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

  await ($.tool as unknown as { run: (i: unknown) => Promise<unknown> }).run({ tool: 'mcp__my-radar__mission_update', ...MISSION } as never)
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
    tool: 'mcp__my-radar__mission_update',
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
    ($.tool as unknown as { run: (i: unknown) => Promise<unknown> }).run({ tool: 'mcp__my-radar__mission_update', ...MISSION, ...input } as never)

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

// O comando /my-radar entra na fila e espera o Claude parar: o botão não pode depender dele.
test('o botão Radar abre o painel na hora, sem passar pela fila de comandos', PT, async ($, on) => {
  const opened: string[] = []
  const ran: string[] = []
  const toasts: string[] = []
  let isPlaced = true
  on('clock.now', () => ({ value: 1 }) as never)
  on('clock.every', () => ({ value: () => undefined }) as never)
  on('session.root', () => ({ value: '/repo' }) as never)
  on('session.id', () => ({ value: 's1' }) as never)
  on('process.run', () => ({ value: { exitCode: 1, stdout: '', stderr: 'x' } }) as never)
  on('store.get', () => ({ value: undefined }) as never)
  on('ui.toast', (_$, e) => {
    toasts.push(JSON.stringify(e))
    return { value: undefined } as never
  })
  on('ui.open', (_$, e) => {
    opened.push((e as unknown as { id: string }).id)
    return { value: isPlaced ? { isPlaced } : { isPlaced, reason: 'no-surface' } } as never
  })
  on('command.run', (_$, e) => {
    ran.push((e as unknown as { command: string }).command)
    return { text: 'ok' } as never
  })
  await ($.tool as unknown as { run: (i: unknown) => Promise<unknown> }).run({ tool: 'mcp__my-radar__mission_update', ...MISSION } as never)
  for (const surface of ['terminal', 'vscode'] as const) {
    const ui = await $.ui.mount({ ...BAND, surface })
    await ui.press({ key: 'radar' } as never)
    await ui.unmount()
  }
  expect(opened).toEqual(['my-radar', 'my-radar'])
  expect(ran).toEqual([])
  expect(toasts).toEqual([])

  // Sem onde desenhar o painel, o botão avisa em vez de ficar mudo.
  isPlaced = false
  const ui = await $.ui.mount({ ...BAND, surface: 'vscode' })
  await ui.press({ key: 'radar' } as never)
  await ui.unmount()
  expect(toasts.join()).toContain('Radar indisponível agora.')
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
  // A mesma resposta que o collect.py do my-radar dá (chat_emojis): as duas regras andam juntas.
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
  const ran = await ($.tool as unknown as { run: (i: unknown) => Promise<unknown> }).run({ tool: 'mcp__my-radar__mission_update', ...MISSION } as never)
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
  const ran = await ($.tool as unknown as { run: (i: unknown) => Promise<unknown> }).run({ tool: 'mcp__my-radar__mission_update', ...MISSION } as never)
  expect(JSON.stringify(ran)).toContain('Band updated: 1/3 done.')
  const ui = await $.ui.mount({ ...BAND, surface: 'vscode' })
  expect(await ui.find({ type: 'Svg', alt: 'S3 · to do' } as never)).toBeTruthy()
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
