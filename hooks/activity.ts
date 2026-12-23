import type { EngineInterface } from 'claude-code'

import type { Lang } from '../types'

// O que este chat está fazendo agora, para o my-merge-radar mostrar todos os chats juntos:
// ~/.claude/mission-band/activity/<sessionId>.json. "working" desde o começo do turno; "permission"
// e "question" desde o momento em que passou a esperar o usuário; "idle" desde que parou.
export type ActivityState = 'working' | 'permission' | 'question' | 'idle'
export type Activity = { state: ActivityState; since: number; doing: string; subagents: number }

const short = (text: unknown, n = 70) => {
  const one = String(text ?? '').replace(/\s+/g, ' ').trim()
  return one.length > n ? `${one.slice(0, n - 1)}…` : one
}
const base = (path: unknown) => String(path ?? '').split('/').pop() ?? ''

const WORDS = {
  en: {
    running: (c: string) => `running ${c}`,
    reading: (f: string) => `reading ${f}`,
    editing: (f: string) => `editing ${f}`,
    searching: (p: string) => `searching ${p}`,
    subagent: (d: string) => `subagent: ${d}`,
    researching: (q: string) => `researching ${q}`,
    page: (u: string) => `reading the page ${u}`,
    skill: (k: string) => `using the skill ${k}`,
    question: 'a question for you',
    using: (t: string) => `using ${t}`,
  },
  pt: {
    running: (c: string) => `rodando ${c}`,
    reading: (f: string) => `lendo ${f}`,
    editing: (f: string) => `editando ${f}`,
    searching: (p: string) => `procurando ${p}`,
    subagent: (d: string) => `subagente: ${d}`,
    researching: (q: string) => `pesquisando ${q}`,
    page: (u: string) => `lendo a página ${u}`,
    skill: (k: string) => `usando a skill ${k}`,
    question: 'pergunta para você',
    using: (t: string) => `usando ${t}`,
  },
}

// A short phrase, in the chat's language, of what the tool is about to do.
export function describe(tool: string, input: unknown, lang: Lang = 'en'): string {
  const w = WORDS[lang]
  const i = (input ?? {}) as Record<string, unknown>
  switch (tool) {
    case 'Bash':
      return i.description ? short(i.description) : w.running(short(i.command, 50))
    case 'Read':
      return w.reading(base(i.file_path))
    case 'Edit':
    case 'Write':
    case 'NotebookEdit':
      return w.editing(base(i.file_path ?? i.notebook_path))
    case 'Grep':
    case 'Glob':
      return w.searching(short(i.pattern, 40))
    case 'Agent':
    case 'Task':
      return w.subagent(short(i.description ?? i.prompt, 60))
    case 'WebSearch':
      return w.researching(short(i.query, 50))
    case 'WebFetch':
      return w.page(short(i.url, 50))
    case 'Skill':
      return w.skill(short(i.skill, 40))
    case 'AskUserQuestion': {
      const q = Array.isArray(i.questions) ? (i.questions[0] as Record<string, unknown> | undefined)?.question : undefined
      return short(q ?? w.question, 90)
    }
    default:
      return w.using(tool.startsWith('mcp__') ? tool.split('__').slice(1).join(' · ') : tool)
  }
}

export async function writeActivity($: EngineInterface, a: Activity): Promise<void> {
  const home = await $.env.get('HOME')
  if (!home) return
  const sessionId = await $.session.id()
  const record = {
    schema: 1,
    sessionId,
    state: a.state,
    since: new Date(a.since).toISOString(),
    doing: a.doing,
    subagents: a.subagents,
    updatedAt: new Date(await $.clock.now()).toISOString(),
  }
  await $.fs.write(`${home}/.claude/mission-band/activity/${sessionId}.json`, JSON.stringify(record, null, 2))
}
