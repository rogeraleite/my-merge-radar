import type { EngineInterface } from 'claude-code'

// Emoji de identificação: cada chat aberto (em qualquer projeto) tem um emoji só dele, que abre o
// título do chat ("🦊 Corrigindo o login"). O my-radar resolve pela mesma regra (collect.py,
// "chat_emojis"): mudar aqui é mudar lá.
//
// Regra: cada chat aberto reivindica um emoji, com a data em que passou a usá-lo. Em ordem dessa
// data (empate: sessionId), quem chegou antes fica com o emoji; quem pede um já tomado, ou nenhum,
// recebe o primeiro livre do POOL, a partir de uma posição tirada do sessionId.
//
// De onde vem a reivindicação de cada chat aberto:
//   1. ~/.claude/mission-band/emoji/<sessionId>.json, { emoji, since }, gravado pelo mission-band;
//   2. senão, o emoji que abre o nome do chat (~/.claude/sessions/<pid>.json), desde nameSince/startedAt;
//   3. senão, nenhuma.

export const POOL = [
  '🦊', '🐙', '🦉', '🐝', '🦋', '🐢', '🐬', '🦄', '🍄', '🌵', '🌻', '🍉', '🍋', '🍒', '🥑', '🎈',
  '🎯', '🎲', '🎸', '🎨', '🧩', '🪁', '🚀', '🛸', '⛵', '🚲', '🏰', '🗿', '🌋', '🌈', '⚡', '🔥',
  '💎', '🔔', '📦', '🧲', '🔭', '🧪', '🪐', '🌙', '⭐', '🍀', '🌊', '🐳', '🦀', '🐞', '🦜', '🐧',
  '🦒', '🦓', '🐘', '🦔', '🐌', '🍩', '🧁', '🍕', '🥨', '🧀', '🍓', '🫐', '🥥', '🎃', '🪴', '🌲',
]

export type Claim = { id: string; emoji: string; since: number }

// Variação de apresentação (U+FE0F) não faz outro emoji: "⚡️" e "⚡" são o mesmo.
export const norm = (e: string): string => e.replace(/️/g, '').trim()

// O emoji que abre um título: o primeiro pedaço antes do espaço, curto, sem letra nem dígito ASCII
// e com algum caractere de símbolo. A mesma regra está em collect.py (leading_emoji).
export function leadingEmoji(name: string): string {
  const token = name.trim().split(' ')[0] ?? ''
  if (token === '' || token.length > 12 || /[A-Za-z0-9]/.test(token)) return ''
  for (const ch of token) if ((ch.codePointAt(0) ?? 0) >= 0x2190) return token
  return ''
}

export function stripEmoji(name: string): string {
  const e = leadingEmoji(name)
  return e === '' ? name.trim() : name.trim().slice(e.length).trim()
}

function start(id: string): number {
  let sum = 0
  for (let i = 0; i < id.length; i++) sum += id.charCodeAt(i)
  return sum % POOL.length
}

export function resolve(claims: Claim[]): Map<string, string> {
  const order = [...claims].sort((a, b) => {
    const sa = a.emoji === '' ? Infinity : a.since
    const sb = b.emoji === '' ? Infinity : b.since
    return sa !== sb ? sa - sb : a.id < b.id ? -1 : a.id > b.id ? 1 : 0
  })
  const taken = new Set<string>()
  const out = new Map<string, string>()
  for (const c of order) {
    let got = c.emoji !== '' && !taken.has(norm(c.emoji)) ? c.emoji : ''
    if (got === '') {
      const s = start(c.id)
      for (let i = 0; i < POOL.length && got === ''; i++) {
        const e = POOL[(s + i) % POOL.length] ?? ''
        if (!taken.has(norm(e))) got = e
      }
      if (got === '') got = POOL[s] ?? '🧭'
    }
    taken.add(norm(got))
    out.set(c.id, got)
  }
  return out
}

// O emoji que o chat gravou para si, se gravou.
export async function savedClaim($: EngineInterface, home: string, sessionId: string): Promise<{ emoji: string; since: number } | null> {
  try {
    const c = JSON.parse(await $.fs.read(`${home}/.claude/mission-band/emoji/${sessionId}.json`)) as Record<string, unknown>
    return typeof c.emoji === 'string' && c.emoji !== '' && typeof c.since === 'number' ? { emoji: c.emoji, since: c.since } : null
  } catch {
    return null
  }
}

// O nome que o Claude Code inventa para um chat sem título: a pasta do projeto e um sufixo ("meu-app-a2").
const isMadeUp = (d: Record<string, unknown>): boolean => {
  const folder = typeof d.cwd === 'string' ? (d.cwd.split('/').filter(Boolean).pop() ?? '') : ''
  const name = typeof d.name === 'string' ? stripEmoji(d.name) : ''
  return folder !== '' && name.startsWith(`${folder}-`) && /^[0-9a-z]{1,4}$/.test(name.slice(folder.length + 1))
}

export type OpenChat = { sessionId: string; name: string; isNamed: boolean; claim: { emoji: string; since: number } | null; fallbackSince: number }

// Os chats abertos agora, cada um com a reivindicação que gravou (se gravou).
export async function openChats($: EngineInterface, home: string): Promise<OpenChat[]> {
  const dir = `${home}/.claude/sessions`
  const entries = (await $.fs.list(dir)).filter(
    x => x.kind === 'file' && /^\d+\.json$/.test(x.name),
  )
  const rows: { pid: number; sessionId: string; name: string; isNamed: boolean; since: number }[] = []
  for (const x of entries) {
    try {
      const d = JSON.parse(await $.fs.read(`${dir}/${x.name}`)) as Record<string, unknown>
      if (typeof d.sessionId !== 'string' || typeof d.pid !== 'number') continue
      const since = typeof d.nameSince === 'number' ? d.nameSince : typeof d.startedAt === 'number' ? d.startedAt : Infinity
      rows.push({ pid: d.pid, sessionId: d.sessionId, name: typeof d.name === 'string' ? d.name : '', isNamed: !isMadeUp(d), since })
    } catch {
      // arquivo de outro chat sendo reescrito: fica de fora desta vez
    }
  }
  if (rows.length === 0) return []
  const ps = await $.process.run(['ps', '-o', 'pid=', '-p', rows.map(r => r.pid).join(',')])
  const alive = new Set(ps.stdout.split(/\s+/).filter(Boolean).map(Number))
  const out: OpenChat[] = []
  for (const r of rows) {
    if (!alive.has(r.pid)) continue
    out.push({
      sessionId: r.sessionId,
      name: r.name,
      isNamed: r.isNamed,
      claim: await savedClaim($, home, r.sessionId),
      fallbackSince: r.since,
    })
  }
  return out
}

export const claimOf = (c: OpenChat): Claim =>
  c.claim
    ? { id: c.sessionId, emoji: c.claim.emoji, since: c.claim.since }
    : { id: c.sessionId, emoji: leadingEmoji(c.name), since: c.fallbackSince }
