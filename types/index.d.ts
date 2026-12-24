export type MissionStory = { id: string; title: string; status: 'todo' | 'doing' | 'done' | 'blocked' }

export type Mission = {
  feature: string
  ref?: string
  source?: string
  sprint: string
  summary: string
  emblem: string
  stories: MissionStory[]
  updatedAgo: string
  staleTurns: number
}

// The mission band (ex mission-band): the chat's mission as mission_update wrote it.
export type StoryStatus = 'todo' | 'doing' | 'done' | 'blocked'
export type Story = { id: string; title: string; detail?: string; status: StoryStatus }
export type BandMission = {
  // Título em linguagem simples sugerido pelo Claude; versões antigas gravaram sem ele.
  title?: string
  feature: string
  ref: string
  source: string
  sprint: string
  summary: string
  emblem: string
  stories: Story[]
  updatedAt: number
}

// O emoji que identifica o chat entre os abertos, e desde quando (ms).
export type Ident = { emoji: string; since: number }

export type Session = {
  sessionId: string
  /** Emoji no other open conversation has (mission-band's, else one the pane picks); "" in older snapshots. */
  emoji?: string
  /** The emoji + the conversation's title. */
  name: string
  status: string
  cwd: string | null
  lastCwd: string | null
  gitBranch: string | null
  lastAt: string | null
  isSelf: boolean
  mission?: Mission | null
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

export type Triage = {
  verdict: 'merged' | 'equivalent' | 'stale' | 'keep'
  reasons: string[]
  days: number | null
  canDelete: boolean
  deleteBlock: string | null
}

export type Explanation = {
  sha: string
  headline: string
  commits: Record<string, string>
  pending: boolean
  failed: string | null
}

export type LedgerEntry = {
  tip: string
  fork: string
  remote: boolean
  firstSeen: string
  lastSeen: string
  title: string | null
  goal: string | null
}

export type ClosedEpic = LedgerEntry & { name: string; how: 'merge' | 'squash'; closedAt: string; base: string }

export type Ledger = { open: Record<string, LedgerEntry>; closed: ClosedEpic[] }

export type Epic = {
  name: string
  how: 'merge' | 'squash' | 'merge-commit'
  closedAt: string | null
  when: string
  title: string | null
  goal: string | null
  tip: string | null
  fork: string | null
}

export type Pulse = {
  number: number
  since: { kind: 'pulse' | 'tag' | 'none'; label: string | null; sha: string | null }
  sinceFull: string | null
  epics: Epic[]
  threshold: number
  ready: boolean
  dir: string
  lastFile: string | null
  commits: number
}

export type Deleted = { name: string; sha: string; remote: boolean; at: string }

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
  triage: Triage | null
  /** Merged branches only: the environments (publication keys) that already have it. */
  publishedIn?: string[]
}

export type GraphRow = {
  sha: string
  short: string
  subject: string
  /** The plain-language half of a "<sentence> · <technical title>" subject; null in any other subject. */
  human: string | null
  tech: string | null
  /** Open conversations that made this commit, and those whose branch tip it is now (session ids). */
  chats: string[]
  here: string[]
  when: string
  author: string
  lane: number
  refs: string[]
  isMerge: boolean
  segs: [number, number][]
  /** Publications (by key) that run this commit. */
  live?: string[]
  /** The first environment does not have this commit yet. */
  unpublished?: boolean
}

/** The commit an environment runs, or the newest version tag, as the repository records it. */
export type Publication = {
  key: 'pilot' | 'production' | 'staging' | 'version'
  label: string
  sha: string
  short: string
  image: string | null
  source: 'ref' | 'commit' | 'version'
  /** The ref's name, or the short hash of the commit that recorded the publication. */
  by: string
  when: string
  /** Commits of the base it lacks, how many of them touch more than docs, and commits only it has. */
  waiting: number
  waitingCode: number
  outside: number
}

/** An open Claude conversation on this machine, any project, and what it is doing. */
export type Agent = {
  sessionId: string
  emoji: string
  title: string
  /** The folder name of the conversation's project. */
  project: string
  /** working, waiting for a permission or an answer, or stopped (waiting for the next message). */
  state: 'working' | 'permission' | 'question' | 'idle'
  /** Since when (ms): working since the turn started, waiting since it began to wait, stopped since it stopped. */
  since: number | null
  /** What it is doing now, as mission-band recorded it; null without mission-band. */
  doing: string | null
  subagents: number
  /** The mission's current story, when it has one. */
  story: string | null
  isSelf: boolean
}

/** An open Claude conversation in this repository, as the graph marks it. */
export type Chat = {
  sessionId: string
  /** The emoji + the conversation's title. */
  name: string
  /** The conversation's identification emoji, unique among open conversations. */
  emblem: string
  feature: string
  branch: string | null
  status: string
  isSelf: boolean
  color: number
}

/** Plain-language titles the model wrote for commits whose subject has none, by full hash. */
export type Titles = { done: Record<string, string>; pending: boolean; failed: string | null }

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
  // reach: how many rows the latest commit of every open chat needs (absent in older snapshots).
  graph: { rows: GraphRow[]; lanes: number; reach?: number }
  chats: Chat[]
  publications?: Publication[]
  flutterflow: FlutterFlow | null
  sessionsTotal: number
  /** Every open conversation on the machine; absent in snapshots older than 0.13.0. */
  agents?: Agent[]
  generatedAt: string
  pulse: Pulse
  ledger: Ledger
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
  confirmDelete: string | null
  showEpics: boolean
}

export type Lang = 'en' | 'pt'

declare module 'claude-code' {
  interface PluginState {
    'my-radar': {
      snapshot: Shaped<Snapshot | null>
      view: Shaped<View>
      busy: string | null
      error: string | null
      lang: Lang
      openCommit: string | null
      openAgent: string | null
      // How many graph commits to draw; "Show more" raises it.
      graphLimit: number
      summaries: Shaped<Record<string, Summary>>
      explanations: Shaped<Record<string, Explanation>>
      titles: Shaped<Titles>
      deleted: Deleted[]
      // The mission band.
      mission: Shaped<BandMission | null>
      staleTurns: number
      tick: number
      userTitle: string | null
      editing: boolean
      ident: Ident | null
      expanded: boolean
      inspected: string | null
      // The conversation the band's values above belong to, and its name while it has no mission.
      owner: string | null
      chatName: string
    }
  }
}
