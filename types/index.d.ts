export type Session = {
  sessionId: string
  name: string
  status: string
  cwd: string | null
  lastCwd: string | null
  gitBranch: string | null
  lastAt: string | null
  isSelf: boolean
}

export type Commit = { short: string; subject: string; when: string; author: string }

export type Sprint = {
  path: string
  matchedBy: string | null
  title: string | null
  goal: string | null
  etapa: string
  deploy: string
  a3: string | null
  a4: string | null
  complete: boolean
  reviewed: boolean
}

export type Harness = {
  slug: string | null
  ffBranch: string | null
  scope: string[]
  worktree: string | null
  createdAt: string | null
}

export type HistoryItem = {
  sessionId: string
  title: string | null
  prompts: string[]
  first: string | null
  last: string | null
  lastAgo: string
  lines: number
  name: string | null
  status: string
  isSelf: boolean
}

export type Areas = {
  files: number
  folders: { path: string; files: number }[]
  more: number
}

export type Summary = {
  sha: string
  text: string
  pending: boolean
  failed: string | null
}

export type Branch = {
  name: string
  sha: string
  date: string
  when: string
  upstream: string
  track: string
  ahead: number
  behind: number
  merged: boolean
  isRemote: boolean
  worktree: string | null
  harness: Harness | null
  commits: Commit[]
  conflicts: string[]
  dirty: string[]
  sessions: Session[]
  sprint: Sprint | null
  description: string | null
  areas: Areas | null
  history: HistoryItem[]
  historyMore: number
  blockers: string[]
  notes: string[]
  safe: boolean
}

export type GraphRow = {
  short: string
  subject: string
  when: string
  author: string
  lane: number
  refs: string[]
  isMerge: boolean
  segs: [number, number][]
}

export type FlutterFlow = {
  available: boolean
  active: string | null
  open: { name: string; id: string; active: boolean; closed: boolean }[]
  closedCount: number
  error: string | null
  fetchedAt: string | null
  head: string | null
}

export type Snapshot = {
  ok: true
  repo: { top: string; mainRoot: string; base: string; name: string }
  base: { name: string; sha: string; when: string; upstream: string; sessions: Session[] }
  branches: Branch[]
  merged: Branch[]
  graph: { rows: GraphRow[]; lanes: number }
  flutterflow: FlutterFlow | null
  sessionsTotal: number
  generatedAt: string
}

export type DiffView = {
  branch: string
  base: string
  stat: string
  patch: string
  truncated: boolean
}

export type View = {
  expanded: string[]
  msgFor: string | null
  showGraph: boolean
  showMerged: boolean
  diff: DiffView | null
}

export type Lang = 'en' | 'pt'

declare module 'claude-code' {
  interface PluginState {
    'my-merge-radar': {
      snapshot: Shaped<Snapshot | null>
      view: Shaped<View>
      busy: string | null
      error: string | null
      lang: Lang
      summaries: Shaped<Record<string, Summary>>
    }
  }
}
