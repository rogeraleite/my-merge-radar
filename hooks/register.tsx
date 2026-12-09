import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, Timer } from 'claude-code'

import type { Branch, DiffView, GraphRow, HistoryItem, Lang, Session, Snapshot, Summary, View } from '../types'

const PANE = 'my-merge-radar'
const REFRESH_MS = 60_000

const snapshot = atom({ plugin: 'my-merge-radar', key: 'snapshot' } as const, null, { shape: 'snap-2' })
const view = atom(
  { plugin: 'my-merge-radar', key: 'view' } as const,
  { expanded: [], msgFor: null, showGraph: true, showMerged: false, diff: null } as View,
  { shape: 'view-1' },
)
const busy = atom({ plugin: 'my-merge-radar', key: 'busy' } as const, null)
const error = atom({ plugin: 'my-merge-radar', key: 'error' } as const, null)
const langAtom = atom({ plugin: 'my-merge-radar', key: 'lang' } as const, 'en')
const summaries = atom(
  { plugin: 'my-merge-radar', key: 'summaries' } as const,
  {} as Record<string, Summary>,
  { shape: 'sum-1' },
)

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

async function runCollector($: EngineInterface, args: string[], timeoutMs: number): Promise<unknown> {
  const ran = await $.process.run(['python3', '-I', collector($), ...args], { timeoutMs })
  if (ran.exitCode !== 0) {
    throw new Error((ran.stderr || ran.stdout || 'collector failed').trim().split('\n').slice(-1)[0])
  }
  return JSON.parse(ran.stdout)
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
    const data = (await runCollector(
      $,
      ['snapshot', cwd, '--self', self, '--ff-ttl', String(ffTtl), '--lang', lang],
      120_000,
    )) as Snapshot | { ok: false; error: string }
    if (!data.ok) {
      await update($, error, () => data.error)
    } else {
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

async function openPane($: EngineInterface): Promise<void> {
  const lang = await read($, langAtom)
  await $.ui.open({ id: PANE, title: STRINGS[lang].title })
  if (!timer) timer = $.clock.every(REFRESH_MS, () => void refresh($))
  void refresh($)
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
        {snap.base.sessions.length > 0 && (
          <Text dimColor>
            {s.baseSessions(base)}{' '}
            {snap.base.sessions.map(x => `${x.name}${x.isSelf ? s.thisOne : ''} — ${stateLabel(x, s)}`).join(' · ')}
          </Text>
        )}
      </Box>
    )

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
                <Text key={`c-${b.name}-${c.short}`} wrap="truncate-end">
                  <Text mono dimColor>
                    {c.short}
                  </Text>{' '}
                  {c.subject} <Text dimColor>· {c.when}</Text>
                </Text>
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
                <Text key={`m-${b.name}`} dimColor>
                  ✓ {b.name} · {b.when}
                  {b.behind ? s.behindShort(b.behind) : ''}
                  {b.worktree ? s.worktreeLeft : ''}
                  {b.sessions.length ? s.stillOpen(b.sessions.map(x => x.name).join(', ')) : ''}
                </Text>
              ))}
          </Box>
        )}
      </Box>
    )
  })
}
