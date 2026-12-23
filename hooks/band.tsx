import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { BandMission as Mission, Ident, Lang, Story, StoryStatus } from '../types'

import { type Activity, describe, writeActivity } from './activity'
import { claimOf, openChats, resolve, stripEmoji } from './emoji'
import { CHAT_COLORS, optionLang } from './shared'

const TOOL = 'mission_update'
const mission = atom({ plugin: 'my-merge-radar', key: 'mission' } as const, null, { shape: 'mission-3' })
// Turnos de trabalho (com ferramentas) desde a última atualização da faixa.
const staleTurns = atom({ plugin: 'my-merge-radar', key: 'staleTurns' } as const, 0)
// Só serve para redesenhar a faixa e manter o "há X min" em dia.
const tick = atom({ plugin: 'my-merge-radar', key: 'tick' } as const, 0)
// Título escrito pelo usuário (✏️ na faixa ou /titulo); vence o sugerido pelo Claude.
const userTitle = atom({ plugin: 'my-merge-radar', key: 'userTitle' } as const, null as string | null)
// A faixa está com o campo de título aberto.
const editing = atom({ plugin: 'my-merge-radar', key: 'editing' } as const, false)
// O emoji que identifica este chat entre os abertos, e desde quando (ver emoji.ts).
const ident = atom({ plugin: 'my-merge-radar', key: 'ident' } as const, null as Ident | null)
// A faixa aberta: a linha única se desdobra em título técnico, resumo inteiro e "agora:".
const expanded = atom({ plugin: 'my-merge-radar', key: 'expanded' } as const, false)
// A story cujo quadrado foi clicado, para mostrar o que ele representa.
const inspected = atom({ plugin: 'my-merge-radar', key: 'inspected' } as const, null as string | null)
// O idioma que o session.start do register.tsx resolveu (mesma chave).
const langAtom = atom({ plugin: 'my-merge-radar', key: 'lang' } as const, 'en' as Lang)
// O retrato do radar (register.tsx grava); a faixa só lê a cor deste chat nele.
const snapshot = atom({ plugin: 'my-merge-radar', key: 'snapshot' } as const, null, { shape: 'snap-4' })

// O que o chat faz agora (ver activity.ts); some num reload, e o próximo evento grava de novo.
let act: Activity = { state: 'idle', since: 0, doing: '', subagents: 0 }
let turnStart = 0

async function setAct($: EngineInterface, patch: Partial<Activity>): Promise<void> {
  act = { ...act, ...patch }
  await writeActivity($, act).catch(() => undefined)
}

// Depois de uma permissão ou pergunta respondida, volta a "trabalhando" desde o começo do turno.
async function resume($: EngineInterface): Promise<void> {
  if (act.state === 'permission' || act.state === 'question') await setAct($, { state: 'working', since: turnStart })
}

const STALE_AFTER = 3
const MINUTE = 60_000

// The band's words in each language. The command is /title in English and /titulo in Portuguese.
export const BAND = {
  en: {
    policy: [
      'Mission band (my-merge-radar): this chat has a band above the prompt that sums up its mission for the user, who keeps many chats open.',
      'When starting work with several steps, call mcp__my-merge-radar__mission_update with a title, feature, sprint, short summary and the stories.',
      'The title and the summary are for a layperson: say what is being done in plain English, with no commit hash, branch name or unexplained acronym.',
      'Update it whenever a story is added, removed, started, finished or blocked, and at the end of each delivery. Do not call it in conversations without multi-step work.',
    ].join(' '),
    sources: (list: string) =>
      ` In this project the mission comes from these sources: ${list}. Take the feature, sprint, stories and ID (ref) from them, and give source with the file and the anchor; do not make up an ID or a sprint. If the work is not in them, use ref "—".`,
    description: [
      "Updates this chat's mission band (above the prompt): title, feature, sprint, summary, emblem and the list of stories.",
      "If the user wrote their own title, the band shows theirs; yours is kept.",
      'Call it at the start of work with several steps and whenever a story is added, removed, started, finished or blocked.',
      'Always send the whole list of stories: one left out leaves the band.',
      'Stories are checkable deliveries; do not mark done what was not checked. Do not make up a sprint or ID: use the plan\'s or "—".',
    ].join(' '),
    field: {
      title:
        'What this chat is doing, in 3 to 6 words, as the user would tell someone: e.g. "Editing settings through XML", "Fixing the app login". No ID, hash, branch or acronym.',
      feature: 'Short name of the feature or mission, e.g. "V6-006 Settings cascade".',
      sprint: 'Sprint or milestone, e.g. "v6 · S2"; "—" if there is none.',
      ref: 'The mission\'s ID in the project\'s plan or decisions (e.g. "V6-006"); "—" if there is none. Required when the project declares sources.',
      source: 'The project file the mission comes from, with an optional anchor (e.g. "docs/delivery/v6-plan.md#settings-cascade").',
      summary:
        'One or two sentences (up to ~240 characters), in plain English, for someone coming back to the chat: the problem, what is being done now and what is left. No commit hash, branch name or unexplained acronym.',
      emblem: 'An emoji that stands for the feature.',
      storyTitle: 'The delivery, in a few words.',
      storyDetail: 'Optional: what has to be ready.',
    },
    toolTitle: 'Chat mission',
    commandDescription: "Gives the mission band a title of your own; with no text, back to the one Claude suggested",
    commandHint: '[title]',
    titleBack: "Band back to the title Claude suggested.",
    titleSet: (t: string) => `Band title: ${t}`,
    noFeature: 'feature is required',
    noStories: 'stories must be a list',
    badStory: (raw: string) => `invalid story: ${raw}`,
    noRef: (list: string) => `this project ties the band to its sources (${list}): give ref, the mission's ID in them (e.g. V6-006), or "—" if there is none.`,
    badSource: (src: string, list: string) => `source "${src}" is not among the project's sources (${list}).`,
    noSourceFile: (file: string) => `source "${file}" does not exist in the project.`,
    badRef: (ref: string, list: string) => `ref "${ref}" does not appear in any of the project's sources (${list}). Use an ID that exists in them, or "—".`,
    notSaved: (err: string) => `could not save the mission: ${err}`,
    updated: (done: number, total: number) => `Band updated: ${done}/${total} done.`,
    userTitle: (t: string) => ` The user chose the title "${t}"; the band shows theirs.`,
    emojiKept: (e: string) => ` This chat's emoji is ${e} (it tells the chat apart from the open ones and does not change; the emblem sent does not count).`,
    nudgeNone: (n: number) => `mission band: there were ${n} turns of work and the mission band was not opened; if this is multi-step work, call mission_update.`,
    nudgeStale: (n: number) => `mission band: ${n} turns of work without an update; if a story changed, call mission_update.`,
    radarDown: 'Radar unavailable right now.',
    now: 'now',
    ago: (n: number, unit: 'min' | 'h' | 'd') => `${n}${unit === 'min' ? ' min' : unit} ago`,
    status: { todo: 'to do', doing: 'in progress', done: 'done', blocked: 'blocked' } as Record<StoryStatus, string>,
    stale: (age: string) => `⚠ out of date, ${age}`,
    titleLabel: 'Title: ',
    save: 'save (empty goes back to the suggested one)',
    cancel: 'cancel',
    collapse: 'collapse the band',
    expand: 'open the band',
    collapseShort: 'collapse',
    details: 'details',
    blockedNow: 'blocked: ',
    doingNow: 'now: ',
    reading: 'reading your request',
    subagent: (d: string) => `subagent · ${d}`,
    wants: (d: string) => `wants: ${d}`,
    idle: 'finished and waits for your message',
    failed: 'stopped with an error and waits for you',
  },
  pt: {
    policy: [
      'Faixa da missão (my-merge-radar): este chat tem uma faixa acima do prompt que resume a missão para o usuário, que mantém muitos chats abertos.',
      `Ao começar trabalho com várias etapas, chame mcp__my-merge-radar__mission_update com título, feature, sprint, resumo curto e as stories.`,
      'O título e o resumo são para leigo: diga o que está sendo feito em português simples, sem hash de commit, nome de branch ou sigla sem explicação.',
      'Atualize-a sempre que uma story entrar, sair, começar, terminar ou travar, e no fim de cada entrega. Não chame em conversas sem trabalho de várias etapas.',
    ].join(' '),
    sources: (list: string) =>
      ` Neste projeto a missão vem destas fontes: ${list}. Tire delas feature, sprint, stories e o ID (ref), e informe source com o arquivo e a âncora; não invente ID nem sprint. Se o trabalho não estiver nelas, use ref "—".`,
    description: [
      'Atualiza a faixa da missão deste chat (acima do prompt): título, feature, sprint, resumo, emblema e a lista de stories.',
      'Se o usuário escreveu o próprio título, a faixa mostra o dele; o seu fica guardado.',
      'Chame no início de um trabalho com várias etapas e sempre que uma story entrar, sair, começar, terminar ou travar.',
      'Envie sempre a lista completa de stories: a que não vier sai da faixa.',
      'Stories são entregas verificáveis; não marque done o que não foi verificado. Não invente sprint/ID: use o do plano ou "—".',
    ].join(' '),
    field: {
      title:
        'O que este chat está fazendo, em 3 a 6 palavras e no gerúndio, como o usuário contaria a alguém: ex. "Editando configurações via XML", "Corrigindo o login no app". Sem ID, hash, branch ou sigla.',
      feature: 'Nome curto da feature/missão, ex.: "V6-006 Cascata de configuração".',
      sprint: 'Sprint ou marco, ex.: "v6 · S2"; "—" se não houver.',
      ref: 'ID da missão no plano/decisões do projeto (ex.: "V6-006"); "—" se não houver. Obrigatório quando o projeto declara fontes.',
      source: 'Arquivo do projeto de onde a missão vem, com âncora opcional (ex.: "docs/delivery/v6-plan.md#configuração-da-nota-em-cascata").',
      summary:
        'Uma ou duas frases (até ~240 caracteres), em português simples, para quem volta ao chat: o problema, o que está sendo feito agora e o que falta. Sem hash de commit, nome de branch ou sigla sem explicação.',
      emblem: 'Um emoji que simboliza a feature.',
      storyTitle: 'Entrega em poucas palavras.',
      storyDetail: 'Opcional: o que precisa estar pronto.',
    },
    toolTitle: 'Missão do chat',
    commandDescription: 'Dá um título seu à faixa da missão; sem texto, volta ao sugerido pelo Claude',
    commandHint: '[título]',
    titleBack: 'Faixa de volta ao título sugerido pelo Claude.',
    titleSet: (t: string) => `Título da faixa: ${t}`,
    noFeature: 'feature é obrigatório',
    noStories: 'stories deve ser uma lista',
    badStory: (raw: string) => `story inválida: ${raw}`,
    noRef: (list: string) => `este projeto liga a faixa às fontes (${list}): informe ref, o ID da missão nelas (ex.: V6-006), ou "—" se não houver.`,
    badSource: (src: string, list: string) => `source "${src}" não está entre as fontes do projeto (${list}).`,
    noSourceFile: (file: string) => `source "${file}" não existe no projeto.`,
    badRef: (ref: string, list: string) => `ref "${ref}" não aparece em nenhuma fonte do projeto (${list}). Use um ID que exista nelas, ou "—".`,
    notSaved: (err: string) => `não consegui gravar a missão: ${err}`,
    updated: (done: number, total: number) => `Faixa atualizada: ${done}/${total} feitas.`,
    userTitle: (t: string) => ` O usuário escolheu o título "${t}"; a faixa mostra o dele.`,
    emojiKept: (e: string) => ` O emoji deste chat é ${e} (identifica o chat entre os abertos e não muda; o emblema enviado não vale).`,
    nudgeNone: (n: number) => `faixa da missão: houve ${n} turnos de trabalho e a faixa da missão não foi aberta; se for trabalho de várias etapas, chame mission_update.`,
    nudgeStale: (n: number) => `faixa da missão: está há ${n} turnos de trabalho sem atualização; se alguma story mudou, chame mission_update.`,
    radarDown: 'Radar indisponível agora.',
    now: 'agora',
    ago: (n: number, unit: 'min' | 'h' | 'd') => `há ${n}${unit === 'min' ? ' min' : unit}`,
    status: { todo: 'a fazer', doing: 'em andamento', done: 'feito', blocked: 'bloqueado' } as Record<StoryStatus, string>,
    stale: (age: string) => `⚠ desatualizada, ${age}`,
    titleLabel: 'Título: ',
    save: 'salvar (vazio volta ao sugerido)',
    cancel: 'cancelar',
    collapse: 'recolher a faixa',
    expand: 'abrir a faixa',
    collapseShort: 'recolher',
    details: 'detalhes',
    blockedNow: 'travado: ',
    doingNow: 'agora: ',
    reading: 'lendo o seu pedido',
    subagent: (d: string) => `subagente · ${d}`,
    wants: (d: string) => `quer ${d}`,
    idle: 'terminou e espera a sua mensagem',
    failed: 'parou com erro e espera você',
  },
}

type BandStrings = (typeof BAND)['en']

// The option set at registration; `auto` falls back to what session.start resolved.
let bandOption: unknown = undefined

export async function bandLang($: EngineInterface): Promise<Lang> {
  return optionLang(bandOption ?? 'en') ?? (await read($, langAtom))
}

async function words($: EngineInterface): Promise<BandStrings> {
  return BAND[await bandLang($)]
}

// Fontes do projeto (opcional): <raiz>/.claude/mission-band.json com { "sources": ["docs/plano.md", "docs/planos/"] }.
// Com elas, a missão cita um ID (ref) e o arquivo de onde veio (source), e o plugin confere os dois.
export type ProjectSources = { root: string; sources: string[] }

export async function projectSources($: EngineInterface): Promise<ProjectSources | null> {
  const root = await $.session.root()
  let raw: string
  try {
    raw = await $.fs.read(`${root}/.claude/mission-band.json`)
  } catch {
    return null
  }
  try {
    const data = JSON.parse(raw) as { sources?: unknown }
    const sources = Array.isArray(data.sources)
      ? data.sources.filter((x): x is string => typeof x === 'string' && x.trim() !== '' && !x.includes('..')).slice(0, 20)
      : []
    return sources.length > 0 ? { root, sources } : null
  } catch {
    return null
  }
}

// Os arquivos .md das fontes: um arquivo, ou os .md de uma pasta (um nível).
async function sourceFiles($: EngineInterface, p: ProjectSources): Promise<string[]> {
  const files: string[] = []
  for (const src of p.sources) {
    const path = `${p.root}/${src.replace(/\/+$/, '')}`
    if (src.endsWith('/')) {
      const entries = await $.fs.list(path).catch(() => [])
      for (const one of entries) if (one.kind === 'file' && one.name.endsWith('.md')) files.push(`${path}/${one.name}`)
    } else {
      files.push(path)
    }
  }
  return files.slice(0, 400)
}

// Confere ref e source contra as fontes; devolve o motivo da recusa, ou null.
export async function checkAgainstSources($: EngineInterface, p: ProjectSources, m: Mission): Promise<string | null> {
  const list = p.sources.join(', ')
  const w = await words($)
  if (m.ref === '') return w.noRef(list)
  if (m.source !== '') {
    const file = m.source.split('#')[0] ?? ''
    if (file.includes('..') || !p.sources.some(src => (src.endsWith('/') ? file.startsWith(src) : file === src))) {
      return w.badSource(m.source, list)
    }
    const exists = await $.fs.read(`${p.root}/${file}`).then(() => true, () => false)
    if (!exists) return w.noSourceFile(file)
  }
  if (m.ref === '—') return null
  for (const file of await sourceFiles($, p)) {
    const body = await $.fs.read(file).catch(() => '')
    if (body.includes(m.ref)) return null
  }
  return w.badRef(m.ref, list)
}

// Cartão público da missão, lido por outros plugins (ex.: my-merge-radar) para mostrar
// todos os chats juntos: ~/.claude/mission-band/sessions/<sessionId>.json.
export async function publish($: EngineInterface): Promise<void> {
  const m = await read($, mission)
  if (m === null) return
  const home = await $.env.get('HOME')
  if (!home) return
  const sessionId = await $.session.id()
  const card = {
    schema: 1,
    sessionId,
    cwd: await $.session.root(),
    title: shownTitle(m, await read($, userTitle)),
    feature: m.feature,
    ref: m.ref,
    source: m.source,
    sprint: m.sprint,
    summary: m.summary,
    emblem: m.emblem,
    stories: m.stories,
    updatedAt: new Date(m.updatedAt).toISOString(),
    staleTurns: await read($, staleTurns),
  }
  await $.fs.write(`${home}/.claude/mission-band/sessions/${sessionId}.json`, JSON.stringify(card, null, 2))
}

// Escolhe o emoji deste chat sem repetir o de outro chat aberto. O que já tem fica com ele; o
// primeiro pedido (`wanted`, o emblema do Claude) só vale se estiver livre. Grava a escolha em
// ~/.claude/mission-band/emoji/<sessionId>.json, que o my-merge-radar também lê.
export async function settleEmoji(
  $: EngineInterface,
  wanted: string,
): Promise<{ emoji: string; ownName: string } | null> {
  const home = await $.env.get('HOME')
  if (!home) return null
  const self = await $.session.id()
  const now = await $.clock.now()
  const chats = await openChats($, home)
  const own = chats.find(c => c.sessionId === self)
  const mine = await read($, ident)
  const claims = chats.filter(c => c.sessionId !== self).map(claimOf)
  claims.push(mine ? { id: self, emoji: mine.emoji, since: mine.since } : { id: self, emoji: wanted, since: now })
  const emoji = resolve(claims).get(self) ?? wanted
  if (mine === null || mine.emoji !== emoji) {
    const next: Ident = { emoji, since: now }
    await update($, ident, () => next)
    await $.fs.write(`${home}/.claude/mission-band/emoji/${self}.json`, JSON.stringify({ sessionId: self, ...next }))
  }
  return { emoji, ownName: own?.name ?? '' }
}

// Abre o painel do my-merge-radar, quando instalado.
async function openRadar($: EngineInterface): Promise<void> {
  try {
    await $.command.run({ command: 'my-merge-radar' })
  } catch {
    $.ui.toast((await words($)).radarDown)
  }
}

// O ID entra antes do nome, a menos que o nome já comece por ele.
export function label(m: Mission): string {
  return m.ref !== '' && m.ref !== '—' && !m.feature.startsWith(m.ref) ? `${m.ref} ${m.feature}` : m.feature
}

// O que a faixa e o título do chat mostram: o do usuário, senão o sugerido, senão a feature.
export function shownTitle(m: Mission, mine: string | null): string {
  return mine ?? (m.title !== undefined && m.title !== '' ? m.title : label(m))
}

async function setUserTitle($: EngineInterface, value: string): Promise<void> {
  const clean = value.trim().slice(0, 80)
  await update($, userTitle, () => (clean === '' ? null : clean))
  await update($, editing, () => false)
  await publish($).catch(() => undefined)
}

async function titleCommand($: EngineInterface, args: string): Promise<string> {
  await setUserTitle($, args)
  const mine = await read($, userTitle)
  const w = await words($)
  return mine === null ? w.titleBack : w.titleSet(mine)
}

export function ago(ms: number, lang: Lang = 'en'): string {
  const w = BAND[lang]
  const min = Math.floor(Math.max(0, ms) / MINUTE)
  if (min < 1) return w.now
  if (min < 60) return w.ago(min, 'min')
  const h = Math.floor(min / 60)
  if (h < 24) return w.ago(h, 'h')
  return w.ago(Math.floor(h / 24), 'd')
}

const STATUSES: readonly StoryStatus[] = ['todo', 'doing', 'done', 'blocked']
const GLYPH: Record<StoryStatus, string> = { todo: '□', doing: '◧', done: '■', blocked: '▨' }
const COLOR: Record<StoryStatus, string> = { todo: 'inactive', doing: 'warning', done: 'success', blocked: 'error' }

const schema = (f: BandStrings['field']) =>
  ({
    type: 'object',
    additionalProperties: false,
    required: ['title', 'feature', 'sprint', 'summary', 'stories'],
    properties: {
      title: { type: 'string', description: f.title },
      feature: { type: 'string', description: f.feature },
      sprint: { type: 'string', description: f.sprint },
      ref: { type: 'string', description: f.ref },
      source: { type: 'string', description: f.source },
      summary: { type: 'string', description: f.summary },
      emblem: { type: 'string', description: f.emblem },
      stories: {
        type: 'array',
        maxItems: 30,
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['id', 'title', 'status'],
          properties: {
            id: { type: 'string' },
            title: { type: 'string', description: f.storyTitle },
            detail: { type: 'string', description: f.storyDetail },
            status: { type: 'string', enum: STATUSES },
          },
        },
      },
    },
  }) as const

const text = (value: unknown, max: number, fallback = ''): string =>
  typeof value === 'string' && value.trim() !== '' ? value.trim().slice(0, max) : fallback

function parse(input: Record<string, unknown>, now: number, w: BandStrings): Mission | string {
  const feature = text(input.feature, 80)
  if (feature === '') return w.noFeature
  if (!Array.isArray(input.stories)) return w.noStories

  const stories: Story[] = []
  for (const raw of input.stories.slice(0, 30)) {
    const one = (raw ?? {}) as Record<string, unknown>
    const status = STATUSES.find(s => s === one.status)
    const id = text(one.id, 24)
    const title = text(one.title, 100)
    if (status === undefined || id === '' || title === '') return w.badStory(JSON.stringify(raw))
    const detail = text(one.detail, 200)
    stories.push(detail === '' ? { id, title, status } : { id, title, detail, status })
  }

  const title = text(input.title, 80)

  return {
    ...(title === '' ? {} : { title }),
    feature,
    ref: text(input.ref, 40),
    source: text(input.source, 200),
    sprint: text(input.sprint, 40, '—'),
    summary: text(input.summary, 300),
    emblem: text(input.emblem, 8, '🧭'),
    stories,
    updatedAt: now,
  }
}

// O começo da sessão da faixa: o hook session.start do módulo (register.tsx) chama.
export async function bandStart($: EngineInterface, lang?: Lang): Promise<void> {
    const w = BAND[lang ?? (await bandLang($))]
    $.clock.every(MINUTE, async () => {
      if ((await read($, mission)) !== null) await update($, tick, n => n + 1)
    })
    await $.tool.register({
      name: TOOL,
      title: w.toolTitle,
      description: w.description,
      inputSchema: schema(w.field),
      isDeferred: false,
      isConcurrencySafe: true,
    })
    // The command's name spelled where it is registered: /title in English, /titulo in Portuguese.
    if (w === BAND.pt) await $.command.register({ name: 'titulo', description: w.commandDescription, argumentHint: w.commandHint })
    else await $.command.register({ name: 'title', description: w.commandDescription, argumentHint: w.commandHint })
}

// A seção do prompt de sistema que pede a faixa; o hook prompt.compose do módulo (register.tsx) a junta.
export async function bandSection($: EngineInterface): Promise<{ id: string; text: string; scope: 'session' }> {
    const sources = await projectSources($).catch(() => null)
    const w = await words($)
    const text = sources === null ? w.policy : `${w.policy}${w.sources(sources.sources.join(', '))}`
    return { id: 'my-merge-radar:mission-band', text, scope: 'session' }
}

export const registerBand: Register = (on, options) => {
  let worked = false
  bandOption = options?.language

  // Only the language's command is registered (bandStart); either name runs it.
  on('command.run', { command: 'title' }, async ($, e) => ({ text: await titleCommand($, e.args) }))
  on('command.run', { command: 'titulo' }, async ($, e) => ({ text: await titleCommand($, e.args) }))

  on('tool.run', { tool: 'mcp__my-merge-radar__mission_update' }, async ($, e) => {
    const w = await words($)
    const parsed = parse(e as unknown as Record<string, unknown>, await $.clock.now(), w)
    if (typeof parsed === 'string') return { deny: parsed }
    const sources = await projectSources($).catch(() => null)
    if (sources !== null) {
      const refused = await checkAgainstSources($, sources, parsed)
      if (refused !== null) return { deny: refused }
    }
    // O emblema vira o emoji de identificação do chat: o mesmo enquanto o chat estiver aberto.
    const asked = parsed.emblem
    const settled = await settleEmoji($, asked).catch(() => null)
    if (settled !== null) parsed.emblem = settled.emoji
    try {
      await update($, mission, () => parsed)
      await update($, staleTurns, () => 0)
      await publish($).catch(() => undefined)
    } catch (error) {
      return { deny: w.notSaved(String(error)) }
    }
    const done = parsed.stories.filter(s => s.status === 'done').length

    const mine = await read($, userTitle)
    const note = mine === null ? '' : w.userTitle(mine)
    const kept = parsed.emblem === asked ? '' : w.emojiKept(parsed.emblem)

    return { result: `${w.updated(done, parsed.stories.length)}${note}${kept}` }
  })

  on('tool.call', ($, e, next) => {
    if (e.tool !== 'mcp__my-merge-radar__mission_update') worked = true

    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    if (worked) {
      worked = false
      await update($, staleTurns, n => n + 1).catch(() => undefined)
      await publish($).catch(() => undefined)
    }

    return next(e)
  })

  // O que o chat está fazendo, para o my-merge-radar: trabalhando (desde o começo do turno), esperando
  // uma permissão ou uma resposta a uma pergunta (desde quando passou a esperar) ou parado.
  on('classic.PreToolUse', async ($, e, next) => {
    if (e.tool === 'mcp__my-merge-radar__mission_update') return next(e)
    const now = await $.clock.now()
    const lang = await bandLang($)
    const doing = describe(e.tool, e, lang)
    const inAgent = (e as { agentId?: string }).agentId !== undefined
    if (e.tool === 'AskUserQuestion') await setAct($, { state: 'question', since: now, doing })
    else await setAct($, { state: 'working', since: turnStart || now, doing: inAgent ? BAND[lang].subagent(doing) : doing })
    return next(e)
  })
  on('classic.PermissionRequest', async ($, e, next) => {
    const lang = await bandLang($)
    await setAct($, { state: 'permission', since: await $.clock.now(), doing: BAND[lang].wants(describe(e.tool_name, e.tool_input, lang)) })
    return next(e)
  })
  on('classic.PostToolUse', async ($, e, next) => {
    await resume($)
    return next(e)
  })
  on('classic.PostToolUseFailure', async ($, e, next) => {
    await resume($)
    return next(e)
  })
  on('classic.PermissionDenied', async ($, e, next) => {
    await resume($)
    return next(e)
  })
  on('classic.SubagentStart', async ($, e, next) => {
    await setAct($, { subagents: act.subagents + 1 })
    return next(e)
  })
  on('classic.SubagentStop', async ($, e, next) => {
    await setAct($, { subagents: Math.max(0, act.subagents - 1) })
    return next(e)
  })
  on('classic.Stop', async ($, e, next) => {
    await setAct($, { state: 'idle', since: await $.clock.now(), doing: (await words($)).idle, subagents: 0 })
    return next(e)
  })
  on('classic.StopFailure', async ($, e, next) => {
    await setAct($, { state: 'idle', since: await $.clock.now(), doing: (await words($)).failed, subagents: 0 })
    return next(e)
  })

  // Título do chat: emoji + título, para a lista de conversas dizer do que se trata. O emoji é
  // único entre os chats abertos; sem missão, ele vai na frente do nome que o chat já tem.
  on('classic.UserPromptSubmit', async ($, e, next) => {
    const answered = await next(e)
    turnStart = await $.clock.now()
    await setAct($, { state: 'working', since: turnStart, doing: (await words($)).reading })
    const m = await read($, mission)
    const settled = await settleEmoji($, m?.emblem ?? '').catch(() => null)
    if (m !== null && settled !== null && settled.emoji !== m.emblem) {
      await update($, mission, x => (x === null ? x : { ...x, emblem: settled.emoji }))
      await publish($).catch(() => undefined)
    }
    const emoji = settled?.emoji ?? m?.emblem ?? ''
    if (m !== null) return { ...answered, sessionTitle: `${emoji} ${shownTitle(m, await read($, userTitle))}` }
    const name = stripEmoji(settled?.ownName ?? '')

    return name === '' || emoji === '' ? answered : { ...answered, sessionTitle: `${emoji} ${name}` }
  })

  // Lembrete ao modelo, invisível para o usuário: a cada 3 turnos de trabalho sem atualizar a faixa.
  on('prompt.submit', async ($, e, next) => {
    worked = false
    const turns = await read($, staleTurns)
    if (turns < STALE_AFTER || turns % STALE_AFTER !== 0) return next(e)
    const m = await read($, mission)
    const w = await words($)
    const nudge = m === null ? w.nudgeNone(turns) : w.nudgeStale(turns)

    return next({ ...e, context: [...(e.context ?? []), nudge] })
  })

  // Linha 1: o título inteiro, ✏️ e Radar. Linha 2: progresso, quadradinhos e o resumo cortado, que abre
  // o resto (título técnico, sprint, idade, resumo inteiro, agora). Contorno na cor do chat no radar.
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const m = await read($, mission)
    if (m === null || e.props.hasSurvey) return next(e)

    const { Box, Text, Button, Input } = $.ui.resolve(e)
    await read($, tick)
    const lang = await bandLang($)
    const w = BAND[lang]
    const LABEL = w.status
    const mine = await read($, userTitle)
    const title = shownTitle(m, mine)
    const isEditing = await read($, editing)
    // O nome técnico (ID + feature) fica ao lado, apagado, quando o título não o repete.
    const technical = label(m) !== title ? label(m) : ''
    const age = ago((await $.clock.now()) - m.updatedAt, lang)
    const isStale = (await read($, staleTurns)) >= STALE_AFTER
    const done = m.stories.filter(s => s.status === 'done').length
    const now = m.stories.find(s => s.status === 'blocked') ?? m.stories.find(s => s.status === 'doing')

    const isOpen = await read($, expanded)
    const picked = await read($, inspected)
    const shownStory = m.stories.find(s => s.id === picked)
    const staleTag = isStale ? `${w.stale(age)} · ` : ''
    // O contorno da faixa na cor do chat no radar, para achar o chat de relance.
    const snap = await read($, snapshot)
    const me = snap?.chats.find(c => c.isSelf)
    const stroke = me ? CHAT_COLORS[me.color % CHAT_COLORS.length]! : 'promptBorder'

    const storyLine = (s: Story) => (
      <Text wrap="wrap" maxLines={3}>
        <Text color={COLOR[s.status]}>
          {s.id} · {LABEL[s.status]}
        </Text>
        <Text>
          {' — '}
          {s.title}
          {s.detail ? `: ${s.detail}` : ''}
        </Text>
      </Text>
    )

    return (
      <Box key="mission" flexDirection="column" borderStyle="round" borderColor={stroke} paddingX={1}>
        {isEditing ? (
          <Box flexDirection="row">
            <Box flexGrow={1} flexShrink={1}>
              <Input
                key="title"
                label={`${m.emblem} ${w.titleLabel}`}
                value={title}
                placeholder={m.title ?? label(m)}
                submitLabel={w.save}
                autoFocus
                onSubmit={value => void setUserTitle($, value)}
              />
            </Box>
            <Button key="cancel" label={w.cancel} onPress={() => void update($, editing, () => false)} />
          </Box>
        ) : (
          <Box flexDirection="column">
          <Box flexDirection="row" alignItems="center">
            <Box flexGrow={1} flexShrink={1}>
              <Text wrap="wrap">
                {isStale && <Text color="warning">{staleTag}</Text>}
                {m.emblem} <Text bold>{title}</Text>
              </Text>
            </Box>
            <Button key="edit" label="✏️" onPress={() => void update($, editing, () => true)} />
            <Button key="radar" label="📡 Radar" onPress={() => openRadar($)} />
          </Box>
          <Box flexDirection="row" alignItems="center">
            <Text dimColor>
              {done}/{m.stories.length}{' '}
            </Text>
            {m.stories.map(s => (
              <Box key={`sq-${s.id}`} hover={{ scope: `mb-${s.id}` }}>
                <Button
                  key={`sqb-${s.id}`}
                  plain
                  label={`${s.id} · ${LABEL[s.status]}`}
                  onPress={() => void update($, inspected, x => (x === s.id ? null : s.id))}
                >
                  <Text color={COLOR[s.status]}>{GLYPH[s.status]}</Text>
                </Button>
              </Box>
            ))}
            <Box flexGrow={1} flexShrink={1} paddingLeft={1}>
              <Button key="expand" plain label={isOpen ? w.collapse : w.expand} onPress={() => void update($, expanded, x => !x)}>
                <Text wrap="truncate-end" dimColor>
                  {m.summary !== '' ? m.summary : isOpen ? w.collapseShort : w.details}
                </Text>
              </Button>
            </Box>
          </Box>
          </Box>
        )}
        {shownStory && storyLine(shownStory)}
        {isOpen && (
          <Box flexDirection="column">
            <Text wrap="wrap">
              {technical !== '' && <Text dimColor>{technical} · </Text>}
              <Text dimColor>{m.sprint} · </Text>
              {isStale ? <Text color="warning">{w.stale(age)}</Text> : <Text dimColor>{age}</Text>}
              {m.source !== '' && <Text dimColor> · 📄 {m.source.split('#')[0]}</Text>}
            </Text>
            {m.summary !== '' && <Text wrap="wrap">{m.summary}</Text>}
            {now && (
              <Text wrap="wrap">
                <Text dimColor>{now.status === 'blocked' ? w.blockedNow : w.doingNow}</Text>
                <Text color={COLOR[now.status]}>{now.title}</Text>
              </Text>
            )}
          </Box>
        )}
        {m.stories
          .filter(s => s.id !== picked)
          .map(s => (
            <Box key={`hv-${s.id}`} display="none" hover={{ scope: `mb-${s.id}`, display: 'flex' }}>
              {storyLine(s)}
            </Box>
          ))}
      </Box>
    )
  })
}
