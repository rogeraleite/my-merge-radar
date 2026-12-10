import { atom, read, update } from 'claude-code'
import type { ElementTable, EngineInterface, Register, Timer } from 'claude-code'

import type {
  Branch,
  Deleted,
  DiffView,
  Explanation,
  GraphRow,
  HistoryItem,
  Lang,
  Ledger,
  Mission,
  Session,
  Snapshot,
  Summary,
  Triage,
  View,
} from '../types'

const PANE = 'my-merge-radar'
const REFRESH_MS = 60_000

const snapshot = atom({ plugin: 'my-merge-radar', key: 'snapshot' } as const, null, { shape: 'snap-3' })
const view = atom(
  { plugin: 'my-merge-radar', key: 'view' } as const,
  { expanded: [], msgFor: null, showGraph: true, showMerged: false, diff: null, confirmDelete: null, showEpics: false } as View,
  { shape: 'view-2' },
)
const busy = atom({ plugin: 'my-merge-radar', key: 'busy' } as const, null)
const error = atom({ plugin: 'my-merge-radar', key: 'error' } as const, null)
const langAtom = atom({ plugin: 'my-merge-radar', key: 'lang' } as const, 'en')
const summaries = atom(
  { plugin: 'my-merge-radar', key: 'summaries' } as const,
  {} as Record<string, Summary>,
  { shape: 'sum-1' },
)
const explanations = atom(
  { plugin: 'my-merge-radar', key: 'explanations' } as const,
  {} as Record<string, Explanation>,
  { shape: 'exp-1' },
)
const deletedAtom = atom({ plugin: 'my-merge-radar', key: 'deleted' } as const, [] as Deleted[])

// Module variables start over at every reload, which is what the timer needs.
let timer: Timer | null = null
let inflight = false

const LANE_COLORS = ['#4f8fe6', '#d9822b', '#3fa46a', '#b566d6', '#d24f5a', '#2aa7b8', '#c9a227', '#7a86f0']

const STRINGS = {
  en: {
    title: 'Merge Radar',
    commandDescription: 'Open the merge radar: branches, commits, conversations, sprint and what is safe to merge',
    opened: 'Merge Radar opened. It refreshes every minute.',
    refreshing: 'Refreshing…',
    collectFailed: 'Collection failed: ',
    loadingDiff: (b: string) => `Loading the diff of ${b}…`,
    diffFailed: 'Diff failed: ',
    busy: 'busy',
    idle: 'idle',
    refreshNow: 'Refresh now',
    hideGraph: 'Hide graph',
    showGraph: 'Show graph',
    updatedAt: (t: string) => `updated at ${t}`,
    collecting: 'Collecting branches, conversations and sprints…',
    back: '← Back',
    against: 'against',
    noDiff: '(no differences)',
    bigDiff: 'Large diff: showing only the start. The rest is in Git.',
    nothing: 'Nothing to show.',
    ffError: (e: string) => `FlutterFlow: could not list the branches (${e})`,
    ffLine: (active: string, open: string, closed: number, head: string, at: string | null) =>
      `FlutterFlow: active ${active} · open: ${open} · ${closed} closed · head ${head}${at ? ` · read at ${at}` : ''}`,
    none: 'none',
    base: 'base',
    remoteOf: (b: string) => `Remote of ${b}:`,
    counts: (open: number, merged: number, sessions: number) =>
      `${open} open branch(es) · ${merged} already merged · ${sessions} Claude conversation(s) open in this project`,
    baseSessions: (b: string) => `Conversations on ${b} or without a branch:`,
    thisOne: ' (this one)',
    missionNow: 'now:',
    missionBlocked: 'blocked:',
    missionStale: '⚠ stale',
    graphTitle: (b: string) => `Graph (${b} + open branches)`,
    graphAlt: (n: number, b: string) => `Graph of ${n} commits of ${b} and the open branches`,
    lastCommit: (w: string) => ` · last commit ${w}`,
    safe: (b: string) => `✓ Safe to merge into ${b}`,
    unsafe: (n: number) => `⛔ Do not merge yet (${n} blocker(s))`,
    sprint: 'Sprint:',
    noStage: 'stage not given',
    foundBy: (how: string) => ` (found by the ${how})`,
    matchedBy: {
      'branch-line': "'Git branch' line of status.md",
      'branch-line-worktree': "'Git branch' line of status.md in the worktree",
      'harness-scope': 'scope declared in the harness',
      'last-changed': 'last status.md changed on the branch',
    } as Record<string, string>,
    harness: 'Harness:',
    scope: 'scope:',
    conversations: 'Conversations:',
    worktree: 'Worktree:',
    conflictFiles: 'Conflicting files:',
    uncommitted: 'Uncommitted:',
    hideCommits: 'Hide commits',
    commits: (n: number) => `Commits (${n})`,
    viewDiff: 'View diff',
    askMerge: 'Ask Claude to merge',
    askMergeBlocked: 'Ask to merge (blocked)',
    mergeFilled: 'Merge request put in the message box: review it and send.',
    mergeNotFilled: 'Could not write to the message box.',
    cancelMessage: 'Cancel message',
    messageTo: (n: number) => `Message the conversation (${n})`,
    to: (names: string) => `To ${names}`,
    placeholder: 'E.g. where does this branch stand? Anything missing before the merge?',
    send: 'Send',
    delivered: (n: number) => `Message delivered to ${n} conversation(s).`,
    failedTo: (n: number, why: string) => `Failed for ${n}: ${why}`,
    more: (n: number) => `… and ${n} more commit(s)`,
    noneOpen: (b: string) => `No open branches: everything is already in ${b}.`,
    mergedTitle: (b: string, n: number) => `Already merged into ${b} (${n})`,
    behindShort: (n: number) => ` · ${n} behind`,
    worktreeLeft: ' · worktree still exists',
    stillOpen: (names: string) => ` · conversation still open: ${names}`,
    mergeRequest: (b: Branch, base: string, blockers: string) =>
      [
        `I want to merge the branch ${b.name} into ${base}.`,
        `Blockers the Merge Radar pane shows right now:`,
        blockers,
        `Check these points again before changing anything. If everything is clear, ${
          b.harness?.slug
            ? `finish it with the project's session-finish script for "${b.harness.slug}", following the project's agent instructions`
            : `merge ${b.name} into ${base} locally (no push), following the project's rules`
        }.`,
        `If any blocker still holds, explain it to me and do not merge.`,
      ].join('\n'),
    noBlockers: '- none',
    workedOnIn: 'Worked on in:',
    closed: 'closed',
    moreConversations: (n: number) => `… and ${n} more conversation(s)`,
    areas: (n: number) => `Changes ${n} file(s):`,
    moreFolders: (n: number) => ` · +${n} folder(s)`,
    description: 'Description:',
    summarize: 'Summarize with Claude',
    summarizing: 'Summarizing…',
    resummarize: 'Summarize again',
    hideSummary: 'Hide summary',
    summaryFailed: 'Summary failed: ',
    summaryStale: ' (the branch changed since)',
    summaryLabel: 'Summary:',
    summarySystem:
      'You tell a developer what a work branch in their repository is about. From the material given ' +
      '(sprint documents, commits, changed files, and the prompts of the Claude conversations that worked on it), ' +
      'write at most 4 short sentences in English: what the work is for, what looks done, and what looks left ' +
      'before it can be merged. Use only the material; when something is unclear, say so. No headings, no lists.',
    explain: 'Explain commits',
    explaining: 'Explaining…',
    reexplain: 'Explain again',
    explainFailed: 'Explaining failed: ',
    headline: 'In one line:',
    explainSystem:
      'You explain to a developer what each commit of a work branch did. For each commit, write one short sentence ' +
      'in English saying what changed and what for (the effect for users or for the code), without repeating its title. ' +
      'Then a headline: one sentence saying what the whole branch is. Use only the material; when a commit is unclear, ' +
      'say so. Answer only JSON: {"headline": "...", "commits": [{"short": "<hash>", "text": "..."}]}.',
    verdict: {
      merged: '🗑 Can go: already merged',
      equivalent: '🗑 Can go: its changes are already in',
      stale: '💤 Stalled: review and delete?',
      keep: '🌱 Alive',
    } as Record<Triage['verdict'], string>,
    deleteLocal: 'Delete branch',
    deleteRemote: 'Delete on the remote',
    confirmLocal: (n: string) => `Confirm: delete local branch ${n}`,
    confirmRemote: (n: string) => `Confirm: delete ${n} on the remote (affects everyone)`,
    cancel: 'Cancel',
    deleting: (n: string) => `Deleting ${n}…`,
    deletedToast: (n: string, how: string) => `${n} deleted. To bring it back: ${how}`,
    deleteFailed: 'Delete failed: ',
    cleanup: (n: number) => `${n} branch(es) can go`,
    recentlyDeleted: 'Deleted recently (to bring one back, run the command):',
    pulseTitle: (n: number) => `Version pulse ${n}`,
    pulseSince: (kind: string, label: string | null) =>
      kind === 'pulse' ? `since ${label}` : kind === 'tag' ? `since tag ${label}` : 'since the start',
    pulseProgress: (k: number, t: number) => `${k}/${t} epic(s) closed`,
    pulseCommits: (n: number) => `${n} commit(s) on the base`,
    pulseReady: 'Ready: generate the report',
    pulseGenerate: (n: number) => `Generate version-pulse ${n}`,
    pulseEarly: (n: number, k: number, t: number) => `Generate version-pulse ${n} early (${k}/${t})`,
    pulseEpics: (open: boolean, n: number) => `${open ? '▾' : '▸'} Epics in this pulse (${n})`,
    pulseNoEpics: 'No epic closed yet in this window. An epic is a branch that was open and then merged into the base.',
    pulseBuilding: 'Gathering the pulse facts…',
    pulseFilled: 'Pulse request put in the message box: review it and send.',
    pulseFailed: 'Pulse failed: ',
    how: { merge: 'merged', squash: 'squashed', 'merge-commit': 'merge commit' } as Record<string, string>,
    pulseRequest: (n: number, dir: string, facts: string, marker: string, last: string | null) =>
      [
        `Write version pulse ${n} of this project: the report of what the last epics delivered.`,
        `Facts gathered by the Merge Radar pane (epics, commits, changed files by kind, tests by type): ${facts}`,
        `Read that file, then check the code, tests and docs it names before you state anything.`,
        ``,
        `1. Create ${dir}/pulse-${String(n).padStart(3, '0')}.html: one self-contained HTML page (inline CSS, no external`,
        `   files), responsive, light and dark, written in the language of the project's interface. Put this exact tag in its <head>:`,
        `   <meta name="version-pulse" content="${marker}">`,
        `   Sections: summary of the pulse; each epic with its goal and what it delivered; screens that changed;`,
        `   documentation that changed; use cases now supported, as a table with use case, epic, covered by tests`,
        `   (yes / partial / no), test types (unit, integration, system/E2E, smoke…) and the test files; gaps and risks.`,
        `2. Update ${dir}/manual.html, the cumulative user manual (create it if missing): add or adjust the sections`,
        `   for the use cases of this pulse, keep what earlier pulses wrote, and mark what changed in pulse ${n}.`,
        `3. Update ${dir}/index.html: the list of pulses${last ? ` (the previous one is ${last})` : ''} and a link to the manual.`,
        ``,
        `Do not invent coverage: when no test exercises a use case, say "no"; when unsure, say what you could not check.`,
        `Do not change VERSION, CHANGELOG or tags. Follow the project's rules for commits.`,
      ].join('\n'),
  },
  pt: {
    title: 'Radar de merge',
    commandDescription: 'Abre o radar de merge: branches, commits, conversas, sprint e o que é seguro mergear',
    opened: 'Radar de merge aberto. Ele se atualiza a cada minuto.',
    refreshing: 'Atualizando…',
    collectFailed: 'Falha ao coletar: ',
    loadingDiff: (b: string) => `Carregando o diff de ${b}…`,
    diffFailed: 'Diff falhou: ',
    busy: 'ocupada',
    idle: 'ociosa',
    refreshNow: 'Atualizar agora',
    hideGraph: 'Esconder gráfico',
    showGraph: 'Mostrar gráfico',
    updatedAt: (t: string) => `atualizado às ${t}`,
    collecting: 'Coletando branches, conversas e sprints…',
    back: '← Voltar',
    against: 'contra',
    noDiff: '(sem diferenças)',
    bigDiff: 'Diff grande: mostrando só o começo. O resto está no Git.',
    nothing: 'Nada a mostrar.',
    ffError: (e: string) => `FlutterFlow: não consegui listar as branches (${e})`,
    ffLine: (active: string, open: string, closed: number, head: string, at: string | null) =>
      `FlutterFlow: ativa ${active} · abertas: ${open} · ${closed} fechadas · head ${head}${at ? ` · lido às ${at}` : ''}`,
    none: 'nenhuma',
    base: 'base',
    remoteOf: (b: string) => `Remoto da ${b}:`,
    counts: (open: number, merged: number, sessions: number) =>
      `${open} frente(s) em aberto · ${merged} já integrada(s) · ${sessions} conversa(s) do Claude abertas neste projeto`,
    baseSessions: (b: string) => `Conversas na ${b} ou sem branch:`,
    thisOne: ' (esta)',
    missionNow: 'agora:',
    missionBlocked: 'travado:',
    missionStale: '⚠ desatualizada',
    graphTitle: (b: string) => `Gráfico (${b} + frentes em aberto)`,
    graphAlt: (n: number, b: string) => `Gráfico de ${n} commits da ${b} e das frentes em aberto`,
    lastCommit: (w: string) => ` · último commit ${w}`,
    safe: (b: string) => `✓ Seguro para merge na ${b}`,
    unsafe: (n: number) => `⛔ Não mergear agora (${n} bloqueio(s))`,
    sprint: 'Sprint:',
    noStage: 'etapa não informada',
    foundBy: (how: string) => ` (achado pela ${how})`,
    matchedBy: {
      'branch-line': "linha 'Branch Git' do status.md",
      'branch-line-worktree': "linha 'Branch Git' do status.md na worktree",
      'harness-scope': 'escopo declarado no harness',
      'last-changed': 'último status.md alterado na branch',
    } as Record<string, string>,
    harness: 'Harness:',
    scope: 'escopo:',
    conversations: 'Conversas:',
    worktree: 'Worktree:',
    conflictFiles: 'Arquivos em conflito:',
    uncommitted: 'Não commitados:',
    hideCommits: 'Esconder commits',
    commits: (n: number) => `Commits (${n})`,
    viewDiff: 'Ver diff',
    askMerge: 'Pedir merge ao Claude',
    askMergeBlocked: 'Pedir merge (com bloqueios)',
    mergeFilled: 'Pedido de merge colocado na caixa de mensagem: revise e envie.',
    mergeNotFilled: 'Não consegui escrever na caixa de mensagem.',
    cancelMessage: 'Cancelar mensagem',
    messageTo: (n: number) => `Mensagem à conversa (${n})`,
    to: (names: string) => `Para ${names}`,
    placeholder: 'Ex.: em que pé está essa frente? Falta algo para o merge?',
    send: 'Enviar',
    delivered: (n: number) => `Mensagem entregue a ${n} conversa(s).`,
    failedTo: (n: number, why: string) => `Falhou em ${n}: ${why}`,
    more: (n: number) => `… e mais ${n} commit(s)`,
    noneOpen: (b: string) => `Nenhuma frente em aberto: tudo já está na ${b}.`,
    mergedTitle: (b: string, n: number) => `Já integradas na ${b} (${n})`,
    behindShort: (n: number) => ` · ${n} atrás`,
    worktreeLeft: ' · worktree ainda existe',
    stillOpen: (names: string) => ` · conversa ainda aberta: ${names}`,
    mergeRequest: (b: Branch, base: string, blockers: string) =>
      [
        `Quero integrar a frente ${b.name} na ${base}.`,
        `Bloqueios que o painel Radar de merge mostrou agora:`,
        blockers,
        `Confira esses pontos de novo antes de mexer em qualquer coisa. Se estiver tudo limpo, ${
          b.harness?.slug
            ? `finalize com o script session-finish do projeto para "${b.harness.slug}", seguindo as instruções de agente do projeto`
            : `faça o merge de ${b.name} na ${base} localmente (sem push), seguindo as regras do projeto`
        }.`,
        `Se algum bloqueio continuar valendo, me explique e não faça o merge.`,
      ].join('\n'),
    noBlockers: '- nenhum',
    workedOnIn: 'Trabalhada em:',
    closed: 'fechada',
    moreConversations: (n: number) => `… e mais ${n} conversa(s)`,
    areas: (n: number) => `Mexe em ${n} arquivo(s):`,
    moreFolders: (n: number) => ` · +${n} pasta(s)`,
    description: 'Descrição:',
    summarize: 'Resumir com o Claude',
    summarizing: 'Resumindo…',
    resummarize: 'Resumir de novo',
    hideSummary: 'Esconder resumo',
    summaryFailed: 'O resumo falhou: ',
    summaryStale: ' (a branch mudou desde então)',
    summaryLabel: 'Resumo:',
    summarySystem:
      'Você explica a um desenvolvedor do que se trata uma branch de trabalho do repositório dele. Com o material dado ' +
      '(documentos da sprint, commits, arquivos alterados e os pedidos das conversas do Claude que trabalharam nela), ' +
      'escreva no máximo 4 frases curtas em português do Brasil: para que serve o trabalho, o que parece pronto e o que ' +
      'parece faltar antes do merge. Mantenha os termos técnicos em inglês (branch, merge, commit, bottom sheet). ' +
      'Use só o material; quando algo não estiver claro, diga. Sem títulos, sem listas.',
    explain: 'Explicar commits',
    explaining: 'Explicando…',
    reexplain: 'Explicar de novo',
    explainFailed: 'A explicação falhou: ',
    headline: 'Em uma linha:',
    explainSystem:
      'Você explica a um desenvolvedor o que cada commit de uma branch de trabalho fez. Para cada commit, escreva uma ' +
      'frase curta em português do Brasil dizendo o que mudou e para quê (o efeito para quem usa ou para o código), ' +
      'sem repetir o título. Mantenha termos técnicos em inglês (branch, merge, commit). Depois, um headline: uma frase ' +
      'dizendo o que é a branch inteira. Use só o material; quando um commit não estiver claro, diga. Responda só JSON: ' +
      '{"headline": "...", "commits": [{"short": "<hash>", "text": "..."}]}.',
    verdict: {
      merged: '🗑 Pode apagar: já integrada',
      equivalent: '🗑 Pode apagar: as mudanças já estão na base',
      stale: '💤 Parada: revise e apague?',
      keep: '🌱 Viva',
    } as Record<Triage['verdict'], string>,
    deleteLocal: 'Apagar branch',
    deleteRemote: 'Apagar no remoto',
    confirmLocal: (n: string) => `Confirmar: apagar a branch local ${n}`,
    confirmRemote: (n: string) => `Confirmar: apagar ${n} no remoto (afeta todo mundo)`,
    cancel: 'Cancelar',
    deleting: (n: string) => `Apagando ${n}…`,
    deletedToast: (n: string, how: string) => `${n} apagada. Para recuperar: ${how}`,
    deleteFailed: 'Não consegui apagar: ',
    cleanup: (n: number) => `${n} branch(es) podem ser apagadas`,
    recentlyDeleted: 'Apagadas há pouco (para recuperar, rode o comando):',
    pulseTitle: (n: number) => `Version pulse ${n}`,
    pulseSince: (kind: string, label: string | null) =>
      kind === 'pulse' ? `desde ${label}` : kind === 'tag' ? `desde a tag ${label}` : 'desde o início',
    pulseProgress: (k: number, t: number) => `${k}/${t} epic(s) fechada(s)`,
    pulseCommits: (n: number) => `${n} commit(s) na base`,
    pulseReady: 'Pronto: gere o relatório',
    pulseGenerate: (n: number) => `Gerar version-pulse ${n}`,
    pulseEarly: (n: number, k: number, t: number) => `Antecipar version-pulse ${n} (${k}/${t})`,
    pulseEpics: (open: boolean, n: number) => `${open ? '▾' : '▸'} Epics deste pulso (${n})`,
    pulseNoEpics: 'Nenhuma epic fechada nesta janela ainda. Epic é uma branch que esteve aberta e depois entrou na base.',
    pulseBuilding: 'Reunindo os fatos do pulso…',
    pulseFilled: 'Pedido do pulso colocado na caixa de mensagem: revise e envie.',
    pulseFailed: 'O pulso falhou: ',
    how: { merge: 'merge', squash: 'squash', 'merge-commit': 'merge commit' } as Record<string, string>,
    pulseRequest: (n: number, dir: string, facts: string, marker: string, last: string | null) =>
      [
        `Escreva o version pulse ${n} deste projeto: o relatório do que as últimas epics entregaram.`,
        `Fatos reunidos pelo painel Radar de merge (epics, commits, arquivos por tipo, testes por tipo): ${facts}`,
        `Leia esse arquivo e confira no código, nos testes e nos docs o que ele cita antes de afirmar qualquer coisa.`,
        ``,
        `1. Crie ${dir}/pulse-${String(n).padStart(3, '0')}.html: uma página HTML autocontida (CSS inline, sem arquivos`,
        `   externos), responsiva, tema claro e escuro, em pt-BR. Ponha exatamente esta tag no <head>:`,
        `   <meta name="version-pulse" content="${marker}">`,
        `   Seções: resumo do pulso; cada epic com objetivo e o que entregou; telas que mudaram; documentação que`,
        `   mudou; casos de uso suportados, numa tabela com caso de uso, epic, coberto por testes (sim / parcial / não),`,
        `   tipos de teste (unidade, integração, sistema/E2E, smoke…) e arquivos de teste; lacunas e riscos.`,
        `2. Atualize ${dir}/manual.html, o manual de uso acumulado (crie se não existir): acrescente ou ajuste as`,
        `   seções dos casos de uso deste pulso, preserve o que os pulsos anteriores escreveram e marque o que mudou no pulso ${n}.`,
        `3. Atualize ${dir}/index.html: a lista de pulsos${last ? ` (o anterior é ${last})` : ''} e o link para o manual.`,
        ``,
        `Não invente cobertura: se nenhum teste exercita um caso de uso, diga "não"; na dúvida, diga o que não conseguiu conferir.`,
        `Não altere VERSION, CHANGELOG nem tags. Siga as regras do projeto para commits.`,
      ].join('\n'),
  },
}

type Strings = (typeof STRINGS)['en']

function isPortuguese(value: unknown): boolean {
  return typeof value === 'string' && /^(pt|portug)/i.test(value.trim())
}

// The `language` option wins; on `auto`, Claude Code's own `language` setting, then the locale.
async function resolveLang($: EngineInterface, option: unknown): Promise<Lang> {
  if (option === 'pt' || option === 'en') return option
  const setting = await $.settings.read({ key: 'language' }).catch(() => undefined)
  if (typeof setting === 'string' && setting.trim()) return isPortuguese(setting) ? 'pt' : 'en'
  const locale =
    (await $.env.get('LC_ALL')) || (await $.env.get('LC_MESSAGES')) || (await $.env.get('LANG')) || ''
  return isPortuguese(locale) ? 'pt' : 'en'
}

function collector($: EngineInterface): string {
  return `${$.plugin.root}/scripts/collect.py`
}

async function runCollector($: EngineInterface, args: string[], timeoutMs: number, stdin?: string): Promise<unknown> {
  const ran = await $.process.run(
    ['python3', '-I', collector($), ...args],
    stdin === undefined ? { timeoutMs } : { timeoutMs, stdin },
  )
  if (ran.exitCode !== 0) {
    throw new Error((ran.stderr || ran.stdout || 'collector failed').trim().split('\n').slice(-1)[0])
  }
  return JSON.parse(ran.stdout)
}

// The main checkout's folder: the store keys of a repository, the same from any of its worktrees.
async function mainRoot($: EngineInterface): Promise<string> {
  const cwd = await $.session.root()
  const ran = await $.process.run(['git', 'rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd })
  const common = ran.exitCode === 0 ? ran.stdout.trim() : ''
  return common.endsWith('/.git') ? common.slice(0, -5) : common || cwd
}

const ledgerKey = (root: string) => `ledger:${root}`
const explainKey = (root: string) => `explanations:${root}`
const deletedKey = (root: string) => `deleted:${root}`

async function readLedger($: EngineInterface, root: string): Promise<{ value: Ledger | null; version: number }> {
  const held = await $.store.get(ledgerKey(root), { isVersioned: true })
  return { value: (held.value as Ledger | undefined) ?? null, version: held.version }
}

async function refresh($: EngineInterface, ffTtl = 300): Promise<void> {
  if (inflight) return
  inflight = true
  const lang = await read($, langAtom)
  const s = STRINGS[lang]
  await update($, busy, () => s.refreshing)
  try {
    const cwd = await $.session.root()
    const self = await $.session.id()
    const root = await mainRoot($)
    const ledger = await readLedger($, root)
    const data = (await runCollector(
      $,
      ['snapshot', cwd, '--self', self, '--ff-ttl', String(ffTtl), '--lang', lang, '--ledger'],
      120_000,
      JSON.stringify(ledger.value),
    )) as Snapshot | { ok: false; error: string }
    if (!data.ok) {
      await update($, error, () => data.error)
    } else {
      // Another session that wrote first saw the same repository: its ledger is as good as ours.
      await $.store.set(ledgerKey(root), data.ledger, { ifVersion: ledger.version })
      await update($, snapshot, () => data)
      await update($, error, () => null)
    }
  } catch (err) {
    await update($, error, () => `${s.collectFailed}${String((err as Error)?.message ?? err)}`)
  } finally {
    inflight = false
    await update($, busy, () => null)
  }
}

async function loadKept($: EngineInterface): Promise<void> {
  const root = await mainRoot($)
  const kept = (await $.store.get(explainKey(root))) as Record<string, Explanation> | undefined
  if (kept) await update($, explanations, m => ({ ...kept, ...m }))
  const gone = (await $.store.get(deletedKey(root))) as Deleted[] | undefined
  if (gone) await update($, deletedAtom, () => gone)
}

async function openPane($: EngineInterface): Promise<void> {
  void loadKept($)
  const lang = await read($, langAtom)
  await $.ui.open({ id: PANE, title: STRINGS[lang].title })
  if (!timer) timer = $.clock.every(REFRESH_MS, () => void refresh($))
  void refresh($)
}

// Opened by itself at the start of a conversation, only inside a Git repository.
async function openIfRepo($: EngineInterface): Promise<void> {
  try {
    const ran = await $.process.run(['git', 'rev-parse', '--is-inside-work-tree'], { cwd: await $.session.root() })
    if (ran.exitCode === 0 && ran.stdout.trim() === 'true') await openPane($)
  } catch {
    // No Git, or no folder: the pane stays closed and /my-merge-radar still opens it.
  }
}

async function loadDiff($: EngineInterface, branch: string): Promise<void> {
  const lang = await read($, langAtom)
  const s = STRINGS[lang]
  await update($, busy, () => s.loadingDiff(branch))
  try {
    const cwd = await $.session.root()
    const data = (await runCollector($, ['diff', cwd, branch, '--lang', lang], 90_000)) as
      | ({ ok: true } & DiffView)
      | { ok: false; error: string }
    if (!data.ok) {
      $.ui.toast(`${s.diffFailed}${data.error}`)
      return
    }
    const { branch: b, base, stat, patch, truncated } = data
    await update($, view, v => ({ ...v, diff: { branch: b, base, stat, patch, truncated } }))
  } catch (err) {
    $.ui.toast(`${s.diffFailed}${String((err as Error)?.message ?? err)}`)
  } finally {
    await update($, busy, () => null)
  }
}

async function summarize($: EngineInterface, b: Branch): Promise<void> {
  const lang = await read($, langAtom)
  const s = STRINGS[lang]
  const set = (x: Partial<Summary>) =>
    update($, summaries, m => ({
      ...m,
      [b.name]: { sha: b.sha, text: '', pending: false, failed: null, ...m[b.name], ...x },
    }))
  await set({ pending: true, failed: null })
  try {
    const cwd = await $.session.root()
    const data = (await runCollector($, ['about', cwd, b.name, '--lang', lang], 90_000)) as
      | { ok: true; context: string }
      | { ok: false; error: string }
    if (!data.ok) throw new Error(data.error)
    const r = await $.model.complete({
      model: 'haiku',
      system: s.summarySystem,
      prompt: data.context,
      maxTokens: 600,
      timeoutMs: 60_000,
    })
    if (!r.isAnswered) throw new Error(r.reason)
    await set({ sha: b.sha, text: r.text.trim(), pending: false, failed: null })
  } catch (err) {
    await set({ pending: false, failed: String((err as Error)?.message ?? err) })
  }
}

type ExplainReply = { headline?: string; commits?: { short?: string; text?: string }[] }

function parseExplain(text: string): ExplainReply | null {
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start < 0 || end <= start) return null
  try {
    return JSON.parse(text.slice(start, end + 1)) as ExplainReply
  } catch {
    return null
  }
}

const EXPLAIN_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['headline', 'commits'],
  properties: {
    headline: { type: 'string' },
    commits: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['short', 'text'],
        properties: { short: { type: 'string' }, text: { type: 'string' } },
      },
    },
  },
}

async function explain($: EngineInterface, b: Branch): Promise<void> {
  const lang = await read($, langAtom)
  const s = STRINGS[lang]
  const set = (x: Partial<Explanation>) =>
    update($, explanations, m => ({
      ...m,
      [b.name]: { sha: b.sha, headline: '', commits: {}, pending: false, failed: null, ...m[b.name], ...x },
    }))
  await set({ pending: true, failed: null })
  await update($, view, x => (x.expanded.includes(b.name) ? x : { ...x, expanded: [...x.expanded, b.name] }))
  try {
    const cwd = await $.session.root()
    const data = (await runCollector($, ['commits', cwd, b.name, '--lang', lang], 60_000)) as
      | { ok: true; context: string; shorts: string[] }
      | { ok: false; error: string }
    if (!data.ok) throw new Error(data.error)
    const r = await $.model.complete({
      model: 'haiku',
      system: s.explainSystem,
      prompt: data.context,
      schema: EXPLAIN_SCHEMA,
      maxTokens: 3000,
      timeoutMs: 90_000,
    })
    if (!r.isAnswered) throw new Error(r.reason)
    const parsed = parseExplain(r.text)
    if (!parsed) throw new Error('no JSON in the answer')
    const commits: Record<string, string> = {}
    for (const c of parsed.commits ?? []) {
      const key = data.shorts.find(x => c.short && (x.startsWith(c.short) || c.short.startsWith(x)))
      if (key && c.text) commits[key] = c.text.trim()
    }
    await set({ sha: b.sha, headline: (parsed.headline ?? '').trim(), commits, pending: false, failed: null })
    const root = await mainRoot($)
    const all = await read($, explanations)
    const keep = Object.fromEntries(
      Object.entries(all)
        .filter(([, x]) => !x.pending && !x.failed && x.headline)
        .slice(-80),
    )
    await $.store.set(explainKey(root), keep)
  } catch (err) {
    await set({ pending: false, failed: String((err as Error)?.message ?? err) })
  }
}

async function deleteBranch($: EngineInterface, b: Branch): Promise<void> {
  const lang = await read($, langAtom)
  const s = STRINGS[lang]
  await update($, view, x => ({ ...x, confirmDelete: null }))
  await update($, busy, () => s.deleting(b.name))
  try {
    const root = await mainRoot($)
    const sha = (await $.process.run(['git', 'rev-parse', b.name], { cwd: root })).stdout.trim()
    let argv: string[]
    let restore: string
    if (b.isRemote) {
      const slash = b.name.indexOf('/')
      const remote = b.name.slice(0, slash)
      const short = b.name.slice(slash + 1)
      argv = ['git', 'push', remote, '--delete', short]
      restore = `git push ${remote} ${sha}:refs/heads/${short}`
    } else {
      // -d refuses an unmerged branch; a squashed or stalled one needs -D, which the person confirmed.
      argv = ['git', 'branch', b.triage?.verdict === 'merged' ? '-d' : '-D', b.name]
      restore = `git branch ${b.name} ${sha}`
    }
    const ran = await $.process.run(argv, { cwd: root, timeoutMs: 60_000 })
    if (ran.exitCode !== 0) throw new Error((ran.stderr || ran.stdout).trim().split('\n').slice(-1)[0])
    const entry: Deleted = { name: b.name, sha, remote: b.isRemote, at: new Date().toISOString() }
    await update($, deletedAtom, list => [entry, ...list].slice(0, 20))
    await $.store.set(deletedKey(root), await read($, deletedAtom))
    $.ui.toast(s.deletedToast(b.name, restore))
  } catch (err) {
    $.ui.toast(`${s.deleteFailed}${String((err as Error)?.message ?? err)}`)
  } finally {
    await update($, busy, () => null)
    void refresh($, 3600)
  }
}

async function generatePulse($: EngineInterface): Promise<void> {
  const lang = await read($, langAtom)
  const s = STRINGS[lang]
  await update($, busy, () => s.pulseBuilding)
  try {
    const cwd = await $.session.root()
    const root = await mainRoot($)
    const ledger = await readLedger($, root)
    const data = (await runCollector(
      $,
      ['pulse', cwd, '--lang', lang, '--ledger'],
      120_000,
      JSON.stringify(ledger.value),
    )) as
      | { ok: true; path: string; number: number; marker: string; dir: string; lastFile: string | null }
      | { ok: false; error: string }
    if (!data.ok) throw new Error(data.error)
    const res = await $.prompt.fill({ text: s.pulseRequest(data.number, data.dir, data.path, data.marker, data.lastFile) })
    $.ui.toast(res.isFilled ? s.pulseFilled : s.mergeNotFilled)
  } catch (err) {
    $.ui.toast(`${s.pulseFailed}${String((err as Error)?.message ?? err)}`)
  } finally {
    await update($, busy, () => null)
  }
}

function restoreCommand(d: Deleted): string {
  if (!d.remote) return `git branch ${d.name} ${d.sha}`
  const [remote, ...rest] = d.name.split('/')
  return `git push ${remote} ${d.sha}:refs/heads/${rest.join('/')}`
}

function historyState(item: HistoryItem, s: Strings): string {
  if (item.status === 'busy') return s.busy
  if (item.status === 'idle') return s.idle
  if (item.status === 'closed') return s.closed
  return item.status
}

function stateLabel(session: Session, s: Strings): string {
  if (session.status === 'busy') return s.busy
  if (session.status === 'idle') return s.idle
  return session.status
}

const MISSION_GLYPH = { todo: '□', doing: '◧', done: '■', blocked: '▨' } as const
const MISSION_COLOR = { todo: 'inactive', doing: 'warning', done: 'success', blocked: 'error' } as const
const MISSION_STALE_TURNS = 3

// The card mission-band leaves for a conversation: feature, sprint, age and one square per story.
function missionRows(m: Mission, s: Strings, Text: ElementTable<'vscode'>['Text']) {
  const done = m.stories.filter(x => x.status === 'done').length
  const now = m.stories.find(x => x.status === 'blocked') ?? m.stories.find(x => x.status === 'doing')
  const stale = m.staleTurns >= MISSION_STALE_TURNS
  const ref = m.ref && m.ref !== '—' && !m.feature.startsWith(m.ref) ? `${m.ref} ` : ''
  const file = m.source ? m.source.split('#')[0] : ''
  return [
    <Text wrap="truncate-end">
      {'   '}
      {m.emblem} <Text bold>{ref}{m.feature}</Text>
      <Text dimColor> · {m.sprint} · </Text>
      {stale ? <Text color="warning">{s.missionStale}, {m.updatedAgo}</Text> : <Text dimColor>{m.updatedAgo}</Text>}
      {file ? <Text dimColor> · 📄 {file}</Text> : null}
    </Text>,
    ...(m.summary
      ? [
          <Text wrap="wrap" maxLines={3}>
            {'   '}
            {m.summary}
          </Text>,
        ]
      : []),
    <Text wrap="truncate-end">
      {'   '}
      <Text dimColor>
        {done}/{m.stories.length}{' '}
      </Text>
      {m.stories.map(x => (
        <Text color={MISSION_COLOR[x.status]}>{MISSION_GLYPH[x.status]} </Text>
      ))}
      {now && (
        <Text>
          <Text dimColor> {now.status === 'blocked' ? s.missionBlocked : s.missionNow} </Text>
          <Text color={MISSION_COLOR[now.status]}>{now.title}</Text>
        </Text>
      )}
    </Text>,
  ]
}

function esc(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

function cut(text: string, n: number): string {
  return text.length > n ? `${text.slice(0, n - 1)}…` : text
}

function graphSvg(rows: GraphRow[], lanes: number): string {
  const rowH = 22
  const laneW = 14
  const left = 10
  const textX = left + Math.max(lanes, 1) * laneW + 8
  const width = 760
  const height = rows.length * rowH + 8
  const x = (lane: number) => left + lane * laneW
  const y = (r: number) => 12 + r * rowH
  const color = (lane: number) => LANE_COLORS[lane % LANE_COLORS.length]
  const parts: string[] = []
  rows.forEach((row, r) => {
    if (r + 1 >= rows.length) return
    for (const [a, b] of row.segs) {
      const x1 = x(a)
      const x2 = x(b)
      const y1 = y(r)
      const y2 = y(r + 1)
      const lane = a === row.lane ? Math.max(a, b) : a
      const d = x1 === x2 ? `M${x1} ${y1} L${x2} ${y2}` : `M${x1} ${y1} C${x1} ${y1 + rowH * 0.6} ${x2} ${y2 - rowH * 0.6} ${x2} ${y2}`
      parts.push(`<path d="${d}" stroke="${color(lane)}" stroke-width="2" fill="none"/>`)
    }
  })
  rows.forEach((row, r) => {
    const cx = x(row.lane)
    const cy = y(r)
    parts.push(
      row.isMerge
        ? `<circle cx="${cx}" cy="${cy}" r="4" fill="#ffffff" stroke="${color(row.lane)}" stroke-width="2"/>`
        : `<circle cx="${cx}" cy="${cy}" r="4.5" fill="${color(row.lane)}"/>`,
    )
    let tx = textX
    parts.push(`<text x="${tx}" y="${cy + 4}" font-family="ui-monospace, Menlo, monospace" font-size="11" fill="#8a94a3">${esc(row.short)}</text>`)
    tx += 58
    for (const ref of row.refs) {
      const label = cut(ref, 34)
      const w = label.length * 6.4 + 10
      parts.push(`<rect x="${tx}" y="${cy - 8}" width="${w}" height="16" rx="8" fill="${color(row.lane)}"/>`)
      parts.push(`<text x="${tx + 5}" y="${cy + 4}" font-family="ui-sans-serif, system-ui, sans-serif" font-size="11" font-weight="600" fill="#ffffff">${esc(label)}</text>`)
      tx += w + 6
    }
    const room = Math.max(10, Math.floor((width - tx - 70) / 6.3))
    parts.push(`<text x="${tx}" y="${cy + 4}" font-family="ui-sans-serif, system-ui, sans-serif" font-size="12" fill="#7d8796">${esc(cut(row.subject, room))}</text>`)
    parts.push(`<text x="${width - 6}" y="${cy + 4}" text-anchor="end" font-family="ui-sans-serif, system-ui, sans-serif" font-size="10" fill="#9aa3af">${esc(row.when)}</text>`)
  })
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${parts.join('')}</svg>`
}

function graphText(rows: GraphRow[], lanes: number): string[] {
  return rows.map(row => {
    const cells: string[] = []
    const active = new Set<number>()
    for (const [a] of row.segs) active.add(a)
    for (let i = 0; i < lanes; i += 1) {
      cells.push(i === row.lane ? (row.isMerge ? '◎' : '●') : active.has(i) ? '│' : ' ')
    }
    const refs = row.refs.length ? ` (${row.refs.join(', ')})` : ''
    return `${cells.join(' ')}  ${row.short}${refs} ${row.subject}`
  })
}

export const register: Register = (on, options) => {
  on('session.start', async ($, e, next) => {
    const lang = await resolveLang($, options.language)
    await update($, langAtom, () => lang)
    await $.command.register({ name: 'my-merge-radar', description: STRINGS[lang].commandDescription })
    if (options.autoOpen !== false) void openIfRepo($)
    return next(e)
  })

  on('command.run', { command: 'my-merge-radar' }, async $ => {
    await openPane($)
    return { text: STRINGS[await read($, langAtom)].opened }
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const table = $.ui.resolve(e)
    const { Box, Text, Button, Code, Input } = table
    const Svg = 'Svg' in table ? table.Svg : undefined
    const s = STRINGS[await read($, langAtom)]
    const snap = await read($, snapshot)
    const v = await read($, view)
    const working = await read($, busy)
    const problem = await read($, error)
    const sums = await read($, summaries)
    const exps = await read($, explanations)
    const gone = await read($, deletedAtom)

    const toolbar = (
      <Box flexDirection="row" gap={1} flexWrap="wrap" alignItems="center">
        <Button
          key="refresh"
          label={s.refreshNow}
          onPress={() => {
            // Do not wait: collecting can take longer than the 10 s a ui.press gets.
            void refresh($, 30)
          }}
        />
        <Button
          key="graph"
          label={v.showGraph ? s.hideGraph : s.showGraph}
          onPress={() => update($, view, x => ({ ...x, showGraph: !x.showGraph }))}
        />
        <Text dimColor>{working ?? (snap ? s.updatedAt(snap.generatedAt) : '')}</Text>
      </Box>
    )

    if (!snap) {
      return (
        <Box flexDirection="column" gap={1}>
          {toolbar}
          {problem ? <Text color="error">{problem}</Text> : <Text dimColor>{s.collecting}</Text>}
        </Box>
      )
    }

    const base = snap.base.name

    if (v.diff) {
      const d = v.diff
      return (
        <Box flexDirection="column" gap={1}>
          <Box flexDirection="row" gap={1} alignItems="center">
            <Button key="back" label={s.back} onPress={() => update($, view, x => ({ ...x, diff: null }))} />
            <Text bold>
              {d.branch} {s.against} {d.base}
            </Text>
          </Box>
          <Code source={d.stat || s.noDiff} language="text" />
          {d.truncated && <Text color="warning">{s.bigDiff}</Text>}
          {d.patch ? <Code source={d.patch} format="diff" /> : <Text dimColor>{s.nothing}</Text>}
        </Box>
      )
    }

    const ff = snap.flutterflow
    const ffLine = !ff
      ? null
      : ff.error
        ? s.ffError(ff.error)
        : s.ffLine(ff.active ?? '?', ff.open.map(b => b.name).join(', ') || s.none, ff.closedCount, ff.head ?? '?', ff.fetchedAt)

    const header = (
      <Box flexDirection="column">
        <Text bold>
          {snap.repo.name} · {s.base} {base} ({snap.base.sha}, {snap.base.when})
        </Text>
        {snap.base.upstream.trim() !== '' && (
          <Text dimColor>
            {s.remoteOf(base)} {snap.base.upstream}
          </Text>
        )}
        {ffLine && (
          <Text dimColor={!ff?.error} color={ff?.error ? 'warning' : undefined}>
            {ffLine}
          </Text>
        )}
        <Text dimColor>{s.counts(snap.branches.length, snap.merged.length, snap.sessionsTotal)}</Text>
        {(() => {
          const n = [...snap.branches, ...snap.merged].filter(b => b.triage && b.triage.verdict !== 'keep').length
          return n > 0 ? <Text color="warning">🧹 {s.cleanup(n)}</Text> : null
        })()}
        {snap.base.sessions.length > 0 && (
          <Text dimColor>
            {s.baseSessions(base)}{' '}
            {snap.base.sessions.map(x => `${x.name}${x.isSelf ? s.thisOne : ''} — ${stateLabel(x, s)}`).join(' · ')}
          </Text>
        )}
        {snap.base.sessions.map(x =>
          x.mission ? (
            <Box key={`m-base-${x.sessionId}`} flexDirection="column">
              <Text dimColor>💬 {x.name}{x.isSelf ? s.thisOne : ''}</Text>
              {missionRows(x.mission, s, Text)}
            </Box>
          ) : null,
        )}
      </Box>
    )

    const p = snap.pulse
    const pulse = p && (
      <Box flexDirection="column" borderStyle="round" borderColor={p.ready ? 'success' : 'subtle'} paddingX={1}>
        <Text>
          🫀 <Text bold>{s.pulseTitle(p.number)}</Text>
          <Text dimColor>
            {' '}
            · {s.pulseSince(p.since.kind, p.since.label)} · {s.pulseCommits(p.commits)}
          </Text>
        </Text>
        <Text>
          <Text color={p.ready ? 'success' : undefined}>
            {'●'.repeat(Math.min(p.epics.length, p.threshold))}
            {'○'.repeat(Math.max(0, p.threshold - p.epics.length))}
          </Text>{' '}
          {s.pulseProgress(p.epics.length, p.threshold)}
          {p.ready ? <Text color="success"> · {s.pulseReady}</Text> : null}
        </Text>
        <Button
          key="pulse-epics"
          plain
          label={s.pulseEpics(v.showEpics, p.epics.length)}
          onPress={() => update($, view, x => ({ ...x, showEpics: !x.showEpics }))}
        />
        {v.showEpics && p.epics.length === 0 && <Text dimColor>{s.pulseNoEpics}</Text>}
        {v.showEpics &&
          p.epics.map((ep, i) => (
            <Text key={`ep-${i}-${ep.name}`}>
              • <Text bold>{ep.name}</Text>
              <Text dimColor>
                {' '}
                · {s.how[ep.how] ?? ep.how}
                {ep.when ? ` · ${ep.when}` : ''}
              </Text>
              {ep.title || ep.goal ? ` — 🎯 ${[ep.title, ep.goal].filter(Boolean).join(': ')}` : ''}
            </Text>
          ))}
        <Box flexDirection="row" gap={1} flexWrap="wrap">
          <Button
            key="pulse-go"
            label={p.ready ? s.pulseGenerate(p.number) : s.pulseEarly(p.number, p.epics.length, p.threshold)}
            variant={p.ready ? 'primary' : undefined}
            onPress={() => {
              // Do not wait: gathering the facts can take longer than the 10 s a ui.press gets.
              void generatePulse($)
            }}
          />
        </Box>
      </Box>
    )

    const verdictColor = (t: Triage) =>
      t.verdict === 'keep' ? 'success' : t.verdict === 'stale' ? 'warning' : 'subtle'

    const deleteControls = (b: Branch) => {
      const t = b.triage
      if (!t || t.verdict === 'keep') return null
      if (!t.canDelete) return t.deleteBlock ? <Text dimColor>⚠ {t.deleteBlock}</Text> : null
      const confirming = v.confirmDelete === b.name
      return (
        <Box flexDirection="row" gap={1} flexWrap="wrap">
          {confirming ? (
            [
              <Button
                key={`del-yes-${b.name}`}
                variant="primary"
                label={b.isRemote ? s.confirmRemote(b.name) : s.confirmLocal(b.name)}
                onPress={() => {
                  void deleteBranch($, b)
                }}
              />,
              <Button
                key={`del-no-${b.name}`}
                label={s.cancel}
                onPress={() => update($, view, x => ({ ...x, confirmDelete: null }))}
              />,
            ]
          ) : (
            <Button
              key={`del-${b.name}`}
              label={b.isRemote ? s.deleteRemote : s.deleteLocal}
              onPress={() => update($, view, x => ({ ...x, confirmDelete: b.name }))}
            />
          )}
        </Box>
      )
    }

    const rows = snap.graph.rows.slice(0, 60)
    const graph = v.showGraph && rows.length > 0 && (
      <Box flexDirection="column">
        <Text bold>{s.graphTitle(base)}</Text>
        {Svg ? (
          <Svg source={graphSvg(rows, snap.graph.lanes)} alt={s.graphAlt(rows.length, base)} />
        ) : (
          <Box overflowX="scroll" flexDirection="column">
            {graphText(rows, snap.graph.lanes).map((line, i) => (
              <Text key={`g${i}`} mono wrap="truncate-end">
                {line}
              </Text>
            ))}
          </Box>
        )}
      </Box>
    )

    const card = (b: Branch) => {
      const isOpen = v.expanded.includes(b.name)
      const others = b.sessions.filter(x => !x.isSelf)
      const sp = b.sprint
      const how = sp?.matchedBy ? (s.matchedBy[sp.matchedBy] ?? sp.matchedBy) : null
      const sum = sums[b.name]
      const exp = exps[b.name]
      const known = new Set(b.history.map(item => item.sessionId))
      const unlisted = b.sessions.filter(x => !known.has(x.sessionId))
      const areas = b.areas
      return (
        <Box
          key={`card-${b.name}`}
          flexDirection="column"
          borderStyle="round"
          borderColor={b.safe ? 'success' : 'warning'}
          paddingX={1}
        >
          <Text>
            <Text bold>{b.name}</Text>
            <Text color="success"> ↑{b.ahead}</Text>
            <Text color={b.behind ? 'warning' : 'subtle'}> ↓{b.behind}</Text>
            <Text dimColor>{s.lastCommit(b.when)}</Text>
          </Text>
          {b.triage && (
            <Text>
              <Text bold color={verdictColor(b.triage)}>
                {s.verdict[b.triage.verdict]}
              </Text>
              <Text dimColor> · {b.triage.reasons.join(' · ')}</Text>
            </Text>
          )}
          {exp?.headline && (
            <Text>
              <Text bold>{s.headline}</Text> {exp.headline}
              <Text dimColor>{exp.sha !== b.sha ? s.summaryStale : ''}</Text>
            </Text>
          )}
          {exp?.failed && !exp.pending && (
            <Text color="error">
              {s.explainFailed}
              {exp.failed}
            </Text>
          )}
          {sp && (sp.title || sp.goal) && (
            <Text>
              🎯 <Text bold>{sp.title ?? ''}</Text>
              {sp.title && sp.goal ? ': ' : ''}
              {sp.goal ?? ''}
            </Text>
          )}
          {b.description && (
            <Text>
              <Text bold>{s.description}</Text> {b.description}
            </Text>
          )}
          {b.history.length > 0 && (
            <Box flexDirection="column">
              <Text bold>{s.workedOnIn}</Text>
              {b.history.map(item => (
                <Box key={`h-${b.name}-${item.sessionId}`} flexDirection="column">
                  <Text>
                    💬 {item.title ?? item.name ?? item.sessionId.slice(0, 8)}
                    {item.isSelf ? s.thisOne : ''}{' '}
                    <Text dimColor color={item.status === 'closed' ? undefined : 'warning'}>
                      — {historyState(item, s)}
                      {item.lastAgo ? ` · ${item.lastAgo}` : ''}
                    </Text>
                  </Text>
                  {item.prompts[0] && (
                    <Text dimColor wrap="truncate-end">
                      {'   '}“{cut(item.prompts[0], 200)}”
                    </Text>
                  )}
                  {(() => {
                    const m = b.sessions.find(x => x.sessionId === item.sessionId)?.mission
                    return m ? missionRows(m, s, Text) : null
                  })()}
                </Box>
              ))}
              {b.historyMore > 0 && <Text dimColor>{s.moreConversations(b.historyMore)}</Text>}
            </Box>
          )}
          {areas && areas.files > 0 && (
            <Text dimColor>
              📁 {s.areas(areas.files)} {areas.folders.map(f => `${f.path} (${f.files})`).join(' · ')}
              {areas.more ? s.moreFolders(areas.more) : ''}
            </Text>
          )}
          {sum && (sum.text || sum.failed || sum.pending) && (
            <Box flexDirection="column">
              {sum.pending && <Text dimColor>{s.summarizing}</Text>}
              {sum.failed && !sum.pending && (
                <Text color="error">
                  {s.summaryFailed}
                  {sum.failed}
                </Text>
              )}
              {sum.text !== '' && (
                <Text>
                  <Text bold>{s.summaryLabel}</Text> {sum.text}
                  <Text dimColor>{sum.sha !== b.sha ? s.summaryStale : ''}</Text>
                </Text>
              )}
            </Box>
          )}
          <Text bold color={b.safe ? 'success' : 'error'}>
            {b.safe ? s.safe(base) : s.unsafe(b.blockers.length)}
          </Text>
          {b.blockers.map((x, i) => (
            <Text key={`bl${i}`} color="error">
              • {x}
            </Text>
          ))}
          {b.notes.map((x, i) => (
            <Text key={`nt${i}`} dimColor>
              • {x}
            </Text>
          ))}
          {sp && (
            <Text>
              <Text bold>{s.sprint}</Text> {sp.etapa || s.noStage}
            </Text>
          )}
          {sp && (
            <Text dimColor>
              A3 {sp.a3 ?? '—'} · A4 {sp.a4 ?? '—'} · deploy {sp.deploy || '—'} · {sp.path}
              {how ? s.foundBy(how) : ''}
            </Text>
          )}
          {b.harness && (
            <Text dimColor>
              {s.harness} {b.harness.slug} · FlutterFlow {b.harness.ffBranch ?? '—'} · {s.scope}{' '}
              {cut(b.harness.scope.join(', ') || '—', 220)}
            </Text>
          )}
          {unlisted.length > 0 && (
            <Text>
              <Text bold>{s.conversations}</Text>{' '}
              {unlisted.map(x => `${x.name}${x.isSelf ? s.thisOne : ''} — ${stateLabel(x, s)}`).join(' · ')}
            </Text>
          )}
          {unlisted.map(x =>
            x.mission ? (
              <Box key={`m-${b.name}-${x.sessionId}`} flexDirection="column">
                <Text dimColor>💬 {x.name}</Text>
                {missionRows(x.mission, s, Text)}
              </Box>
            ) : null,
          )}
          {b.worktree && (
            <Text dimColor>
              {s.worktree} {b.worktree}
            </Text>
          )}
          {b.conflicts.length > 0 && (
            <Text color="warning">
              {s.conflictFiles} {cut(b.conflicts.join(', '), 300)}
            </Text>
          )}
          {isOpen && b.dirty.length > 0 && (
            <Text color="warning">
              {s.uncommitted} {cut(b.dirty.map(l => l.slice(3)).join(', '), 300)}
            </Text>
          )}
          <Box flexDirection="row" gap={1} flexWrap="wrap">
            <Button
              key={`exp-${b.name}`}
              label={exp?.pending ? s.explaining : exp?.headline ? s.reexplain : s.explain}
              onPress={() => {
                // Do not wait: the model call takes longer than the 10 s a ui.press gets.
                if (!exp?.pending) void explain($, b)
              }}
            />
            <Button
              key={`sum-${b.name}`}
              label={sum?.pending ? s.summarizing : sum?.text ? s.resummarize : s.summarize}
              onPress={() => {
                // Do not wait: the model call takes longer than the 10 s a ui.press gets.
                if (!sum?.pending) void summarize($, b)
              }}
            />
            <Button
              key={`commits-${b.name}`}
              label={isOpen ? s.hideCommits : s.commits(b.ahead)}
              onPress={() =>
                update($, view, x => ({
                  ...x,
                  expanded: x.expanded.includes(b.name) ? x.expanded.filter(n => n !== b.name) : [...x.expanded, b.name],
                }))
              }
            />
            <Button
              key={`diff-${b.name}`}
              label={s.viewDiff}
              onPress={() => {
                void loadDiff($, b.name)
              }}
            />
            <Button
              key={`merge-${b.name}`}
              label={b.safe ? s.askMerge : s.askMergeBlocked}
              variant={b.safe ? 'primary' : undefined}
              onPress={() => {
                const blockers = b.blockers.length ? b.blockers.map(x => `- ${x}`).join('\n') : s.noBlockers
                void $.prompt
                  .fill({ text: s.mergeRequest(b, base, blockers) })
                  .then(res => $.ui.toast(res.isFilled ? s.mergeFilled : s.mergeNotFilled))
              }}
            />
            {others.length > 0 && (
              <Button
                key={`msg-${b.name}`}
                label={v.msgFor === b.name ? s.cancelMessage : s.messageTo(others.length)}
                onPress={() => update($, view, x => ({ ...x, msgFor: x.msgFor === b.name ? null : b.name }))}
              />
            )}
          </Box>
          {deleteControls(b)}
          {v.msgFor === b.name && others.length > 0 && (
            <Input
              key={`input-${b.name}`}
              label={s.to(others.map(x => x.name).join(', '))}
              placeholder={s.placeholder}
              submitLabel={s.send}
              autoFocus
              onSubmit={text => {
                const body = text.trim()
                if (!body) return
                void (async () => {
                  const results = await Promise.all(
                    others.map(x => $.session.send({ to: { sessionId: x.sessionId }, text: body })),
                  )
                  const failed = results.filter(r => !r.isDelivered)
                  $.ui.toast(
                    failed.length === 0
                      ? s.delivered(others.length)
                      : s.failedTo(failed.length, failed.map(r => r.reason).join('; ')),
                  )
                  await update($, view, x => ({ ...x, msgFor: null }))
                })()
              }}
            />
          )}
          {isOpen && (
            <Box flexDirection="column">
              {b.commits.map(c => (
                <Box key={`c-${b.name}-${c.short}`} flexDirection="column">
                  <Text wrap="truncate-end">
                    <Text mono dimColor>
                      {c.short}
                    </Text>{' '}
                    {c.subject} <Text dimColor>· {c.when}</Text>
                  </Text>
                  {exp?.commits[c.short] && <Text dimColor>{`   ↳ ${exp.commits[c.short]}`}</Text>}
                </Box>
              ))}
              {b.ahead > b.commits.length && <Text dimColor>{s.more(b.ahead - b.commits.length)}</Text>}
            </Box>
          )}
        </Box>
      )
    }

    const merged = snap.merged
    return (
      <Box flexDirection="column" gap={1}>
        {toolbar}
        {problem && <Text color="error">{problem}</Text>}
        {header}
        {pulse}
        {graph}
        {snap.branches.length === 0 && <Text dimColor>{s.noneOpen(base)}</Text>}
        {snap.branches.map(card)}
        {merged.length > 0 && (
          <Box flexDirection="column">
            <Button
              key="merged"
              plain
              label={`${v.showMerged ? '▾' : '▸'} ${s.mergedTitle(base, merged.length)}`}
              onPress={() => update($, view, x => ({ ...x, showMerged: !x.showMerged }))}
            />
            {v.showMerged &&
              merged.map(b => (
                <Box key={`m-${b.name}`} flexDirection="column">
                  <Text dimColor>
                    ✓ {b.name} · {b.when}
                    {b.behind ? s.behindShort(b.behind) : ''}
                    {b.worktree ? s.worktreeLeft : ''}
                    {b.sessions.length ? s.stillOpen(b.sessions.map(x => x.name).join(', ')) : ''}
                  </Text>
                  {deleteControls(b)}
                </Box>
              ))}
          </Box>
        )}
        {gone.length > 0 && (
          <Box flexDirection="column">
            <Text dimColor>{s.recentlyDeleted}</Text>
            {gone.slice(0, 5).map(d => (
              <Text key={`gone-${d.name}-${d.at}`} dimColor mono wrap="truncate-end">
                {restoreCommand(d)}
              </Text>
            ))}
          </Box>
        )}
      </Box>
    )
  })
}
