import { openPane } from './register'
import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { BandMission as Mission, Ident, Lang, Story, StoryStatus } from '../types'

import { type Activity, describe, writeActivity } from './activity'
import { claimOf, openChats, resolve, savedClaim, stripEmoji } from './emoji'
import { CHAT_COLORS, colorOf, optionLang } from './shared'

const TOOL = 'mission_update'
const mission = atom({ plugin: 'my-radar', key: 'mission' } as const, null, { shape: 'mission-3' })
// Turnos de trabalho (com ferramentas) desde a última atualização da faixa.
const staleTurns = atom({ plugin: 'my-radar', key: 'staleTurns' } as const, 0)
// Só serve para redesenhar a faixa e manter o "há X min" em dia.
const tick = atom({ plugin: 'my-radar', key: 'tick' } as const, 0)
// Título escrito pelo usuário (✏️ na faixa ou /titulo); vence o sugerido pelo Claude.
const userTitle = atom({ plugin: 'my-radar', key: 'userTitle' } as const, null as string | null)
// A faixa está com o campo de título aberto.
const editing = atom({ plugin: 'my-radar', key: 'editing' } as const, false)
// O emoji que identifica este chat entre os abertos, e desde quando (ver emoji.ts).
const ident = atom({ plugin: 'my-radar', key: 'ident' } as const, null as Ident | null)
// A faixa aberta: a linha única se desdobra em título técnico, resumo inteiro e "agora:".
const expanded = atom({ plugin: 'my-radar', key: 'expanded' } as const, false)
// A story cujo quadrado foi clicado, para mostrar o que ele representa.
const inspected = atom({ plugin: 'my-radar', key: 'inspected' } as const, null as string | null)
// De qual conversa são os valores acima, e o nome dela enquanto não há missão.
const owner = atom({ plugin: 'my-radar', key: 'owner' } as const, null as string | null)
const chatName = atom({ plugin: 'my-radar', key: 'chatName' } as const, '')
// O idioma que o session.start do register.tsx resolveu (mesma chave).
const langAtom = atom({ plugin: 'my-radar', key: 'lang' } as const, 'en' as Lang)
// O retrato do radar (register.tsx grava); a faixa só lê a cor deste chat nele.
const snapshot = atom({ plugin: 'my-radar', key: 'snapshot' } as const, null, { shape: 'snap-4' })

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
      'Mission band (my-radar): this chat has a band above the prompt that sums up its mission for the user, who keeps many chats open.',
      'When starting work with several steps, call mcp__my-radar__mission_update with a title, feature, sprint, short summary and the stories.',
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
    untitled: 'Untitled chat',
    noSteps: 'no steps recorded yet',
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
      'Faixa da missão (my-radar): este chat tem uma faixa acima do prompt que resume a missão para o usuário, que mantém muitos chats abertos.',
      `Ao começar trabalho com várias etapas, chame mcp__my-radar__mission_update com título, feature, sprint, resumo curto e as stories.`,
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
    untitled: 'Chat sem título',
    noSteps: 'nenhuma etapa registrada ainda',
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

// Cartão público da missão, lido por outros plugins (ex.: my-radar) para mostrar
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
    // O sugerido pelo Claude, para a faixa voltar inteira quando o chat é reaberto.
    suggested: m.title ?? '',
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

// O título do usuário em disco, à parte do cartão: vale também para um chat sem missão.
const titleFile = (home: string, sessionId: string) => `${home}/.claude/mission-band/titles/${sessionId}.json`

async function readJson($: EngineInterface, path: string): Promise<Record<string, unknown> | null> {
  try {
    const data = JSON.parse(await $.fs.read(path)) as unknown
    return typeof data === 'object' && data !== null ? (data as Record<string, unknown>) : null
  } catch {
    return null
  }
}

// O estado do plugin vive no processo: ao reabrir um chat (ou trocar de conversa com /resume, /clear)
// ele não é o desta conversa. Aqui a faixa volta como estava, do que o próprio chat gravou em disco.
export async function adopt($: EngineInterface, sessionId: string): Promise<void> {
  const before = await read($, owner)
  if (before === sessionId) return
  await update($, owner, () => sessionId)
  // O plugin foi atualizado com o chat aberto: o que está no estado já é desta conversa.
  if (before === null && ((await read($, mission)) !== null || (await read($, userTitle)) !== null)) return

  const home = await $.env.get('HOME')
  const card = home ? await readJson($, `${home}/.claude/mission-band/sessions/${sessionId}.json`) : null
  const titled = home ? await readJson($, titleFile(home, sessionId)) : null
  const parsed = card === null ? '' : parse({ ...card, title: card.suggested ?? card.title }, Date.parse(String(card.updatedAt)) || 0, BAND.en)
  await update($, mission, () => (typeof parsed === 'string' ? null : parsed))
  await update($, staleTurns, () => (typeof card?.staleTurns === 'number' ? card.staleTurns : 0))
  await update($, userTitle, () => text(titled?.title, 80) || null)
  await update($, ident, () => null)
  await update($, chatName, () => '')
  await update($, inspected, () => null)
  await update($, expanded, () => false)
  await update($, editing, () => false)
}

// Dá ao chat o emoji e o nome que a faixa mostra. Sem nome próprio, vale o começo do primeiro pedido.
async function introduce($: EngineInterface, prompt = ''): Promise<string> {
  const m = await read($, mission)
  const settled = await settleEmoji($, m?.emblem ?? '').catch(() => null)
  if (m !== null && settled !== null && settled.emoji !== m.emblem) {
    await update($, mission, x => (x === null ? x : { ...x, emblem: settled.emoji }))
    await publish($).catch(() => undefined)
  }
  const kept = await read($, chatName)
  // O nome que veio do título do usuário não conta: apagado o título, vale o que o chat tinha.
  const own = settled !== null && settled.ownName !== (await read($, userTitle)) ? settled.ownName : ''
  const name = own || kept || opening(prompt)
  if (name !== kept) await update($, chatName, () => name)
  return settled?.emoji ?? m?.emblem ?? ''
}

// O começo de um pedido, sem os blocos que o editor junta a ele, em uma linha e sem cortar palavra.
export function opening(prompt: string, max = 60): string {
  const one = prompt.replace(/<([\w-]+)[^>]*>[\s\S]*?<\/\1>/g, ' ').replace(/\s+/g, ' ').trim()
  if (one.length <= max) return one
  const cut = one.slice(0, max)
  return `${cut.slice(0, cut.lastIndexOf(' ') > 20 ? cut.lastIndexOf(' ') : max)}…`
}

// Escolhe o emoji deste chat sem repetir o de outro chat aberto. O que já tem fica com ele; o
// primeiro pedido (`wanted`, o emblema do Claude) só vale se estiver livre. Grava a escolha em
// ~/.claude/mission-band/emoji/<sessionId>.json, que o my-radar também lê.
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
  // Reaberto, o chat ainda não tem o emoji no estado: vale o que ele gravou da outra vez.
  const held = await read($, ident)
  const mine = held ?? (await savedClaim($, home, self))
  const claims = chats.filter(c => c.sessionId !== self).map(claimOf)
  claims.push(mine ? { id: self, emoji: mine.emoji, since: mine.since } : { id: self, emoji: wanted, since: now })
  const emoji = resolve(claims).get(self) ?? wanted
  const next: Ident = mine !== null && mine.emoji === emoji ? { emoji, since: mine.since } : { emoji, since: now }
  if (held?.emoji !== emoji) await update($, ident, () => next)
  if (mine?.emoji !== emoji) {
    await $.fs.write(`${home}/.claude/mission-band/emoji/${self}.json`, JSON.stringify({ sessionId: self, ...next }))
  }
  return { emoji, ownName: own?.isNamed ? stripEmoji(own.name) : '' }
}

// Abre o painel direto no clique. Por `$.command.run` o pedido entrava na fila do chat e só rodava
// quando o Claude parava: com ele trabalhando, o botão parecia morto.
async function openRadar($: EngineInterface): Promise<void> {
  const isOpen = await openPane($).catch(() => false)
  if (!isOpen) {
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
  const home = await $.env.get('HOME').catch(() => undefined)
  if (!home) return
  const sessionId = await $.session.id()
  await $.fs.write(titleFile(home, sessionId), JSON.stringify({ sessionId, title: clean })).catch(() => undefined)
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

// O contorno na cor do chat no radar, para achar o chat de relance; fora dele, uma cor fixa do chat.
async function strokeOf($: EngineInterface): Promise<string> {
  const me = (await read($, snapshot))?.chats.find(c => c.isSelf)
  return me ? CHAT_COLORS[me.color % CHAT_COLORS.length]! : colorOf((await read($, owner)) ?? '')
}

// O emoji e o título que a faixa mostra: os da missão ou, sem ela, os do próprio chat.
async function heading($: EngineInterface, m: Mission | null, w: BandStrings): Promise<{ emoji: string; title: string }> {
  const mine = await read($, userTitle)
  const emoji = m?.emblem ?? (await read($, ident))?.emoji ?? '🧭'
  return { emoji, title: m !== null ? shownTitle(m, mine) : (mine ?? ((await read($, chatName)) || w.untitled)) }
}

const STATUSES: readonly StoryStatus[] = ['todo', 'doing', 'done', 'blocked']
const GLYPH: Record<StoryStatus, string> = { todo: '□', doing: '◧', done: '■', blocked: '▨' }
// O quadrado de cada etapa onde há imagem: verde cheio = feito, amarelo pulsando = em andamento, só o
// contorno = a fazer, vermelho = bloqueado. A animação é SMIL, que roda mesmo com o Svg como imagem.
export function storySquare(status: StoryStatus): string {
  const fill = { todo: 'none', doing: '#f5b50b', done: '#22a55b', blocked: '#e5484d' }[status]
  const stroke = status === 'todo' ? '#9aa3af' : fill
  const pulse = status === 'doing' ? '<animate attributeName="fill-opacity" values="1;0.2;1" dur="1.4s" repeatCount="indefinite"/>' : ''
  return `<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 14 14"><rect x="1" y="1" width="12" height="12" rx="2.5" fill="${fill}" stroke="${stroke}" stroke-width="1.5">${pulse}</rect></svg>`
}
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
    // Antes do primeiro desenho, a faixa volta ao que era; o emoji e o nome chegam logo depois.
    await $.session.id().then(id => adopt($, id)).catch(() => undefined)
    void introduce($).catch(() => undefined)
    // The command's name spelled where it is registered: /title in English, /titulo in Portuguese.
    if (w === BAND.pt) await $.command.register({ name: 'titulo', description: w.commandDescription, argumentHint: w.commandHint })
    else await $.command.register({ name: 'title', description: w.commandDescription, argumentHint: w.commandHint })
}

// A seção do prompt de sistema que pede a faixa; o hook prompt.compose do módulo (register.tsx) a junta.
export async function bandSection($: EngineInterface): Promise<{ id: string; text: string; scope: 'session' }> {
    const sources = await projectSources($).catch(() => null)
    const w = await words($)
    const text = sources === null ? w.policy : `${w.policy}${w.sources(sources.sources.join(', '))}`
    return { id: 'my-radar:mission-band', text, scope: 'session' }
}

export const registerBand: Register = (on, options) => {
  let worked = false
  bandOption = options?.language

  // Only the language's command is registered (bandStart); either name runs it.
  on('command.run', { command: 'title' }, async ($, e) => ({ text: await titleCommand($, e.args) }))
  on('command.run', { command: 'titulo' }, async ($, e) => ({ text: await titleCommand($, e.args) }))

  on('tool.run', { tool: 'mcp__my-radar__mission_update' }, async ($, e) => {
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
    if (e.tool !== 'mcp__my-radar__mission_update') worked = true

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

  // O que o chat está fazendo, para o my-radar: trabalhando (desde o começo do turno), esperando
  // uma permissão ou uma resposta a uma pergunta (desde quando passou a esperar) ou parado.
  on('classic.PreToolUse', async ($, e, next) => {
    if (e.tool === 'mcp__my-radar__mission_update') return next(e)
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
    const emoji = await introduce($, e.prompt).catch(() => '')
    const m = await read($, mission)
    const mine = await read($, userTitle)
    if (m !== null) return { ...answered, sessionTitle: `${emoji || m.emblem} ${shownTitle(m, mine)}` }
    const name = mine ?? (await read($, chatName))

    return name === '' || emoji === '' ? answered : { ...answered, sessionTitle: `${emoji} ${name}` }
  })

  // /resume, /clear e afins trocam a conversa dentro do mesmo processo, sem outro session.start.
  on('classic.SessionStart', async ($, e, next) => {
    const answered = await next(e)
    if (e.source !== 'compact') {
      await $.session.id().then(id => adopt($, id)).catch(() => undefined)
      void introduce($).catch(() => undefined)
    }
    return answered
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

  // No VS Code a extensão esconde tudo o que fica acima do prompt enquanto uma pergunta do Claude está
  // aberta: a faixa, resumida e sem botões, vai junto da pergunta.
  on('ui.render', { component: 'AskUserQuestion' }, async ($, e, next) => {
    const dialog = await next(e)
    if (e.surface !== 'vscode') return dialog
    const { Box, Text, Svg } = $.ui.resolve(e)
    const m = await read($, mission)
    const w = await words($)
    const { emoji, title } = await heading($, m, w)
    const stories = m?.stories ?? []
    return (
      <Box flexDirection="column">
        <Box flexDirection="column" borderStyle="round" borderColor={await strokeOf($)} paddingX={1}>
          <Text wrap="wrap">
            {emoji} <Text bold>{title}</Text>
          </Text>
          {stories.length === 0 ? (
            <Text dimColor>{w.noSteps}</Text>
          ) : (
            <Box flexDirection="row" alignItems="center" gap={1}>
              <Text dimColor>
                {stories.filter(s => s.status === 'done').length}/{stories.length}
              </Text>
              {stories.map(s => (
                <Svg source={storySquare(s.status)} alt={`${s.id} · ${w.status[s.status]}`} width={14} height={14} />
              ))}
            </Box>
          )}
        </Box>
        {dialog}
      </Box>
    )
  })

  // Sempre na tela, com ou sem missão. Linha 1: o título inteiro, ✏️ e Radar. Linha 2: progresso,
  // quadradinhos e o resumo cortado, que abre o resto (título técnico, sprint, idade, resumo inteiro, agora).
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const m = await read($, mission)
    if (e.props.hasSurvey) return next(e)

    const table = $.ui.resolve(e)
    const { Box, Text, Button, Input } = table
    // VS Code e celular desenham só o `label` de um Button, em texto: lá o quadrado é um Svg solto e
    // a faixa aberta lista a etapa de cada um (essas telas não têm hover).
    const Svg = (e.surface === 'vscode' || e.surface === 'mobile') && 'Svg' in table ? table.Svg : undefined
    await read($, tick)
    const lang = await bandLang($)
    const w = BAND[lang]
    const LABEL = w.status
    const stories = m?.stories ?? []
    const { emoji, title } = await heading($, m, w)
    const isEditing = await read($, editing)
    // O nome técnico (ID + feature) fica ao lado, apagado, quando o título não o repete.
    const technical = m !== null && label(m) !== title ? label(m) : ''
    const age = m === null ? '' : ago((await $.clock.now()) - m.updatedAt, lang)
    const isStale = m !== null && (await read($, staleTurns)) >= STALE_AFTER
    const done = stories.filter(s => s.status === 'done').length
    const now = stories.find(s => s.status === 'blocked') ?? stories.find(s => s.status === 'doing')

    const isOpen = await read($, expanded)
    const picked = await read($, inspected)
    const shownStory = stories.find(s => s.id === picked)
    const staleTag = isStale ? `${w.stale(age)} · ` : ''
    const stroke = await strokeOf($)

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
                label={`${emoji} ${w.titleLabel}`}
                value={title}
                placeholder={m === null ? title : m.title ?? label(m)}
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
                {emoji} <Text bold>{title}</Text>
              </Text>
            </Box>
            <Button key="edit" label="✏️" onPress={() => void update($, editing, () => true)} />
            <Button key="radar" label="📡 Radar" onPress={() => openRadar($)} />
          </Box>
          {m === null ? (
            <Text dimColor>{w.noSteps}</Text>
          ) : (
          <Box flexDirection="row" alignItems="center" gap={Svg ? 1 : 0}>
            <Text dimColor>
              {done}/{stories.length}{' '}
            </Text>
            {stories.map(s => (
              <Box key={`sq-${s.id}`} hover={{ scope: `mb-${s.id}` }}>
                {Svg ? (
                  <Svg source={storySquare(s.status)} alt={`${s.id} · ${LABEL[s.status]}`} width={14} height={14} />
                ) : (
                  <Button
                    key={`sqb-${s.id}`}
                    plain
                    label={`${s.id} · ${LABEL[s.status]}`}
                    onPress={() => void update($, inspected, x => (x === s.id ? null : s.id))}
                  >
                    <Text color={COLOR[s.status]}>{GLYPH[s.status]}</Text>
                  </Button>
                )}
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
          )}
          </Box>
        )}
        {shownStory && storyLine(shownStory)}
        {m !== null && isOpen && (
          <Box flexDirection="column">
            {Svg &&
              stories.map(s => (
                <Box key={`li-${s.id}`} flexDirection="row" alignItems="center" gap={1}>
                  <Svg source={storySquare(s.status)} alt={LABEL[s.status]} width={14} height={14} />
                  <Text wrap="wrap">{s.title}</Text>
                </Box>
              ))}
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
        {stories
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
