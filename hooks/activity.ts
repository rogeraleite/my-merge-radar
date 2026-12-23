import type { EngineInterface } from 'claude-code'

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

// Uma frase curta, em português, do que a ferramenta vai fazer.
export function describe(tool: string, input: unknown): string {
  const i = (input ?? {}) as Record<string, unknown>
  switch (tool) {
    case 'Bash':
      return i.description ? short(i.description) : `rodando ${short(i.command, 50)}`
    case 'Read':
      return `lendo ${base(i.file_path)}`
    case 'Edit':
    case 'Write':
    case 'NotebookEdit':
      return `editando ${base(i.file_path ?? i.notebook_path)}`
    case 'Grep':
    case 'Glob':
      return `procurando ${short(i.pattern, 40)}`
    case 'Agent':
    case 'Task':
      return `subagente: ${short(i.description ?? i.prompt, 60)}`
    case 'WebSearch':
      return `pesquisando ${short(i.query, 50)}`
    case 'WebFetch':
      return `lendo a página ${short(i.url, 50)}`
    case 'Skill':
      return `usando a skill ${short(i.skill, 40)}`
    case 'AskUserQuestion': {
      const q = Array.isArray(i.questions) ? (i.questions[0] as Record<string, unknown> | undefined)?.question : undefined
      return short(q ?? 'pergunta para você', 90)
    }
    default:
      return tool.startsWith('mcp__') ? `usando ${tool.split('__').slice(1).join(' · ')}` : `usando ${tool}`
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
