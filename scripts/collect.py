#!/usr/bin/env python3
"""Collects the state of a Git repository's branches for the My Merge Radar pane.

Usage:
  collect.py snapshot <cwd> [--self <sessionId>] [--ff-ttl <seconds>] [--lang en|pt]
  collect.py titles <cwd> <sha>...
  collect.py diff <cwd> <branch> [--lang en|pt]
  collect.py about <cwd> <branch> [--lang en|pt]
  collect.py commits <cwd> <branch> [--lang en|pt]
  collect.py pulse <cwd> [--ledger] [--lang en|pt]   (ledger JSON on stdin)

The snapshot also takes --ledger: the epics ledger the pane keeps, on stdin, answered
updated in the snapshot's "ledger" field.

Read-only: nothing here changes the repository, its worktrees or FlutterFlow. `pulse`
writes its facts file into the system's temporary folder, never into the repository.
The merge simulation uses `git merge-tree --write-tree`, which writes loose
objects into Git's object store but touches no branch, index or file.
"""

import calendar
import hashlib
import json
import os
import re
import subprocess
import sys
import tempfile
import time

HOME = os.path.expanduser("~")
TMP = tempfile.gettempdir()
MAX_COMMITS_PER_BRANCH = 30
GRAPH_COMMITS = 90
# How far down the graph reads to reach the latest commit of every open conversation.
GRAPH_REACH_CAP = 400
DIFF_LIMIT = 90_000

MSG = {
    "en": {
        "not_repo": "{cwd} is not a Git repository.",
        "no_commits": "No commits yet: all the work is only in the worktree ({n} file(s))",
        "conflict": "Merge conflict expected with {base} in {n} file(s)",
        "merge_sim_failed": "Could not simulate the merge: {err}",
        "active_session": "Open Claude conversation: {name} ({state})",
        "busy": "busy",
        "idle": "idle",
        "dirty": "{n} uncommitted file(s) in the worktree",
        "no_sprint": "No sprint status.md: definition of done not recorded",
        "sprint_open": "Sprint not done: {stage}",
        "no_stage": "stage not given",
        "not_reviewed": "Review (A3) not done ({state})",
        "not_recorded": "not recorded",
        "behind": "{n} commit(s) behind {base}: merging brings {base} along",
        "self_here": "This conversation is on this branch",
        "remote_only": "Only on the remote (no local branch)",
        "ff_sandbox": "no isolated copy for the CLI: {err}",
        "failed": "failed",
        "usage": "usage: collect.py snapshot|diff <cwd> ...",
        "unknown": "unknown command: {cmd}",
        "ago_day": "{n} day(s) ago",
        "ago_hour": "{n} hour(s) ago",
        "ago_minute": "{n} minute(s) ago",
        "ago_now": "just now",
        "tri_merged": "Already in {base}: nothing is lost by deleting it",
        "tri_equivalent": "Its changes are already in {base} (cherry-picked or squashed): nothing is lost by deleting it",
        "tri_stale": "No commit for {n} day(s), no open conversation and nothing uncommitted: looks abandoned",
        "tri_recent": "Last commit {n} day(s) ago",
        "tri_live": "Open conversation on it",
        "tri_dirty": "Uncommitted work in its worktree",
        "tri_worktree": "Has a worktree: remove the worktree before deleting the branch",
        "tri_partial": "{n} of its {total} commit(s) are already in {base}",
        "tri_self": "This conversation is on it",
        "env_pilot": "Pilot",
        "env_production": "Production",
        "env_staging": "Staging",
    },
    "pt": {
        "not_repo": "{cwd} não é um repositório Git.",
        "no_commits": "Nenhum commit ainda: todo o trabalho está só na worktree ({n} arquivo(s))",
        "conflict": "Conflito previsto com {base} em {n} arquivo(s)",
        "merge_sim_failed": "Não consegui simular o merge: {err}",
        "active_session": "Conversa ativa: {name} ({state})",
        "busy": "ocupada",
        "idle": "ociosa",
        "dirty": "{n} arquivo(s) não commitado(s) na worktree",
        "no_sprint": "Sem status.md de sprint: critério de pronto não registrado",
        "sprint_open": "Sprint não concluída: {stage}",
        "no_stage": "etapa não informada",
        "not_reviewed": "Revisão A3 não concluída ({state})",
        "not_recorded": "não registrada",
        "behind": "{n} commit(s) atrás da {base}: o merge traz a {base} junto",
        "self_here": "Esta conversa está nessa branch",
        "remote_only": "Só existe no remoto (sem branch local)",
        "ff_sandbox": "sem cópia isolada para o CLI: {err}",
        "failed": "falhou",
        "usage": "uso: collect.py snapshot|diff <cwd> ...",
        "unknown": "comando desconhecido: {cmd}",
        "ago_day": "há {n} dia(s)",
        "ago_hour": "há {n} hora(s)",
        "ago_minute": "há {n} minuto(s)",
        "ago_now": "agora há pouco",
        "tri_merged": "Já está na {base}: apagar não perde nada",
        "tri_equivalent": "As mudanças já estão na {base} (cherry-pick ou squash): apagar não perde nada",
        "tri_stale": "Sem commit há {n} dia(s), sem conversa aberta e sem nada pendente: parece abandonada",
        "tri_recent": "Último commit há {n} dia(s)",
        "tri_live": "Tem conversa aberta nela",
        "tri_dirty": "Tem trabalho não commitado na worktree",
        "tri_worktree": "Tem worktree: remova a worktree antes de apagar a branch",
        "tri_partial": "{n} de {total} commit(s) dela já estão na {base}",
        "tri_self": "Esta conversa está nela",
        "env_pilot": "Piloto",
        "env_production": "Produção",
        "env_staging": "Homologação",
    },
}

STALE_DAYS = 21
STALE_DAYS_REMOTE_ONLY = 14  # no local branch and no worktree: nobody is working on it here
PULSE_THRESHOLD = 5
PULSE_DIR = "version-pulse"
PULSE_META = re.compile(r'<meta\s+name="version-pulse"\s+content="([^"]+)"', re.I)
LANG = "en"


def t(key, **kw):
    return MSG.get(LANG, MSG["en"])[key].format(**kw)


def run(args, cwd, timeout=30):
    try:
        p = subprocess.run(args, cwd=cwd, capture_output=True, text=True, timeout=timeout)
        return p.returncode, p.stdout, p.stderr
    except (subprocess.TimeoutExpired, FileNotFoundError, NotADirectoryError) as exc:
        return 127, "", str(exc)


def git(cwd, *args, timeout=30):
    return run(["git", *args], cwd, timeout)


def git_out(cwd, *args):
    code, out, _ = git(cwd, *args)
    return out.strip() if code == 0 else ""


# Git writes relative dates only in English ("41 minutes ago", "2 years, 3 months ago"), whatever the locale.
GIT_UNITS_PT = {"second": ("segundo", "segundos"), "minute": ("minuto", "minutos"), "hour": ("hora", "horas"),
                "day": ("dia", "dias"), "week": ("semana", "semanas"), "month": ("mês", "meses"),
                "year": ("ano", "anos")}
GIT_WHEN = re.compile(r"(\d+) (second|minute|hour|day|week|month|year)s?")


def when_text(text):
    """A relative date from git, in the pane's language: '41 minutes ago' / 'há 41 minutos'."""
    if LANG != "pt" or not text:
        return text
    if text.strip() == "in the future":
        return "no futuro"
    parts = GIT_WHEN.findall(text)
    if not parts or not text.rstrip().endswith("ago"):
        return text
    return "há " + " e ".join(f"{n} {GIT_UNITS_PT[u][0 if n == '1' else 1]}" for n, u in parts)


def under(path, root):
    if not path or not root:
        return False
    path = os.path.realpath(path)
    root = os.path.realpath(root)
    return path == root or path.startswith(root + os.sep)


def clean_md(text, limit=180):
    text = re.sub(r"\[([^\]]+)\]\([^)]*\)", r"\1", text or "")
    text = text.replace("`", "").replace("**", "").strip()
    return text if len(text) <= limit else text[: limit - 1] + "…"


# ---------------------------------------------------------------- repository

def repo_info(cwd):
    top = git_out(cwd, "rev-parse", "--show-toplevel")
    if not top:
        return None
    common = git_out(cwd, "rev-parse", "--path-format=absolute", "--git-common-dir")
    main_root = os.path.dirname(common) if common.endswith(os.sep + ".git") else top
    base = None
    for cand in ("main", "master"):
        if git(main_root, "show-ref", "--verify", "--quiet", f"refs/heads/{cand}")[0] == 0:
            base = cand
            break
    if not base:
        head = git_out(main_root, "symbolic-ref", "--short", "refs/remotes/origin/HEAD")
        base = head or git_out(main_root, "rev-parse", "--abbrev-ref", "HEAD")
    return {"top": top, "mainRoot": main_root, "base": base, "name": os.path.basename(main_root)}


def worktrees(root):
    out = git_out(root, "worktree", "list", "--porcelain")
    result, path = {}, None
    for line in out.splitlines():
        if line.startswith("worktree "):
            path = line[len("worktree "):]
        elif line.startswith("branch refs/heads/") and path:
            result[line[len("branch refs/heads/"):]] = path
    return result


def list_branches(root, base):
    fmt = "%(refname)\x1f%(refname:short)\x1f%(objectname:short)\x1f%(committerdate:iso-strict)\x1f%(committerdate:relative)\x1f%(upstream:short)\x1f%(upstream:track)"
    out = git_out(root, "for-each-ref", "refs/heads", "refs/remotes", f"--format={fmt}")
    local, remote = [], []
    for line in out.splitlines():
        full, short, sha, date, rel, upstream, track = (line.split("\x1f") + [""] * 7)[:7]
        if full.endswith("/HEAD") or full.count("/") < 2:
            continue
        item = {"name": short, "sha": sha, "date": date, "when": when_text(rel), "upstream": upstream, "track": track}
        (local if full.startswith("refs/heads/") else remote).append(item)
    local_names = {b["name"] for b in local}
    remote_only = []
    for b in remote:
        short = b["name"].split("/", 1)[1] if "/" in b["name"] else b["name"]
        if short in local_names or short == base:
            continue
        b["isRemote"] = True
        remote_only.append(b)
    return local, remote_only


# ---------------------------------------------------------------- sprint status.md (optional convention)
#
# A sprint folder holds a status.md with lines such as
#   - **Git branch:** `work/x`      (or **Branch Git:**)
#   - **Stage:** done ...           (or **Etapa:** / **Etapa atual:**)
#   - **Deploy condition:** ...     (or **Condição de deploy:**)
# and optionally a roles table with a "State"/"Estado" column and rows A3_Reviewer / A4_Finalizer.

BRANCH_LINE = r"(Branch Git|Git branch):\*\*[^`]*`"
STAGE_RE = re.compile(r"^\s*-\s*\*\*(?:Etapa(?: atual)?|Stage|Current stage):\*\*\s*(.+)$", re.I)
DEPLOY_RE = re.compile(r"^\s*-\s*\*\*(?:Condição de deploy|Deploy condition|Deploy status):\*\*\s*(.+)$", re.I)
DONE_RE = re.compile(r"conclu|done|complete", re.I)
APPROVED_RE = re.compile(r"conclu|aprov|done|approved|complete", re.I)


# Sections that say what the work is for, in the order they are preferred.
GOAL_HEADINGS = ["objetivo", "objetivos", "objective", "objectives", "goal", "goals", "purpose", "propósito",
                 "escopo", "scope", "resumo", "summary", "contexto", "context"]
HEADING_RE = re.compile(r"^#{2,4}\s+(.+?)\s*#*\s*$")


def goal_from(text):
    """(title, goal): the document's first `# ` heading and the first paragraph of its goal section."""
    lines = (text or "").splitlines()
    title = None
    for line in lines:
        if line.startswith("# "):
            title = clean_md(re.sub(r"\s*[:·—-]\s*status\s*$", "", line[2:].strip(), flags=re.I), 120)
            break
    found = {}
    for i, line in enumerate(lines):
        m = HEADING_RE.match(line)
        if not m:
            continue
        name = re.sub(r"[^\wÀ-ú ]", "", m.group(1)).strip().lower()
        key = next((g for g in GOAL_HEADINGS if name == g or name.startswith(g + " ")), None)
        if not key or key in found:
            continue
        para = []
        for nxt in lines[i + 1:]:
            if nxt.startswith("#"):
                break
            if not nxt.strip():
                if para:
                    break
                continue
            para.append(nxt.strip().lstrip("-* ").strip())
        if para:
            found[key] = clean_md(" ".join(para), 420)
    goal = next((found[g] for g in GOAL_HEADINGS if found.get(g)), None)
    return title, goal


def uses_sprint_status(root, base):
    """True when the base branch has any status.md following the convention above."""
    code, out, _ = git(root, "grep", "-l", "-E", BRANCH_LINE, base, "--", "*status.md")
    return code == 0 and bool(out.strip())


def find_status_md(root, base, ref, branch, harness):
    pattern = BRANCH_LINE + re.escape(branch) + "`"
    code, out, _ = git(root, "grep", "-l", "-E", pattern, ref, "--", "*status.md")
    if code == 0 and out.strip():
        paths = sorted(p.split(":", 1)[1] for p in out.strip().splitlines() if ":" in p)
        return paths[-1], "branch-line"
    for item in (harness or {}).get("scope", []):
        if "/sprints/" in item:
            path = item.rstrip("/") + ("" if item.endswith("status.md") else "/status.md")
            if git(root, "cat-file", "-e", f"{ref}:{path}")[0] == 0:
                return path, "harness-scope"
    out = git_out(root, "log", "--format=", "--name-only", f"{base}..{ref}", "--", "*/sprints/*/status.md")
    for path in out.splitlines():
        if path.strip() and git(root, "cat-file", "-e", f"{ref}:{path.strip()}")[0] == 0:
            return path.strip(), "last-changed"
    return None, None


def find_status_md_on_disk(worktree, branch):
    """Same search, on the worktree's files (includes what is not committed yet)."""
    pattern = BRANCH_LINE + re.escape(branch) + "`"
    code, out, _ = git(worktree, "grep", "-l", "--untracked", "-E", pattern, "--", "*status.md")
    if code != 0 or not out.strip():
        return None
    return sorted(out.strip().splitlines())[-1]


def sprint_status(root, base, ref, branch, harness, worktree=None):
    text = None
    path = how = None
    if worktree and os.path.isdir(worktree):
        path = find_status_md_on_disk(worktree, branch)
        if path:
            how = "branch-line-worktree"
            try:
                text = open(os.path.join(worktree, path), encoding="utf-8").read()
            except OSError:
                text = None
    if not text:
        path, how = find_status_md(root, base, ref, branch, harness)
        if not path:
            return None
        text = git_out(root, "show", f"{ref}:{path}")
    if not text:
        return None
    title, goal = goal_from(text)
    if not goal:
        # The goal often lives next to the status, in the sprint's plan or README.
        folder = os.path.dirname(path)
        for sibling in ("plan.md", "README.md", "readme.md"):
            rel = f"{folder}/{sibling}" if folder else sibling
            other = None
            if how == "branch-line-worktree":
                try:
                    other = open(os.path.join(worktree, rel), encoding="utf-8").read()
                except OSError:
                    other = None
            if other is None:
                other = git_out(root, "show", f"{ref}:{rel}") or None
            if other:
                goal = goal_from(other)[1]
                if goal:
                    break
    stage = deploy = ""
    roles = {}
    state_col = None
    for line in text.splitlines():
        m = STAGE_RE.match(line)
        if m and not stage:
            stage = m.group(1)
        m = DEPLOY_RE.match(line)
        if m and not deploy:
            deploy = m.group(1)
        if line.strip().startswith("|"):
            cells = [c.strip() for c in line.strip().strip("|").split("|")]
            header = next((i for i, c in enumerate(cells) if c in ("Estado", "State", "Status")), None)
            if header is not None:
                state_col = header
            elif cells and re.match(r"^A\d_", cells[0]) and state_col is not None and state_col < len(cells):
                roles.setdefault(cells[0], clean_md(cells[state_col], 60))
    a3 = roles.get("A3_Reviewer")
    a4 = roles.get("A4_Finalizer")
    # "done" has to open the stage (after dates/emoji): "parts A and B done; next: C" does not count.
    lead = re.sub(r"^[^A-Za-zÀ-ú]+", "", clean_md(stage, 400))
    complete = bool(re.match(r"conclu|done|complete", lead, re.I))
    if a3 is not None:
        reviewed = bool(APPROVED_RE.search(a3))
    else:
        reviewed = complete and bool(re.search(r"A3|A4|revis|review", stage, re.I))
    return {
        "path": path,
        "matchedBy": how,
        "title": title,
        "goal": goal,
        "etapa": clean_md(stage),
        "deploy": clean_md(deploy),
        "a3": a3,
        "a4": a4,
        "complete": complete,
        "reviewed": reviewed,
    }


# ---------------------------------------------------------------- optional session harness
#
# Projects that create one worktree per work front with a script can register them as JSON files
# ({slug, git_branch, ff_branch, scope[], worktree}) under <state dir>/sessions. The state dir comes
# from an env var ending in _HARNESS_STATE_DIR, or from a `*_STATE_DIR:-<path>}` default in
# scripts/_session_lib.sh.

def harness_sessions(main_root):
    lib = os.path.join(main_root, "scripts", "_session_lib.sh")
    state_dir = None
    if os.path.isfile(lib):
        try:
            m = re.search(r"_STATE_DIR:-([^}]+)\}", open(lib, encoding="utf-8").read())
            if m:
                state_dir = m.group(1)
        except OSError:
            pass
    env_dir = next((v for k, v in os.environ.items() if k.endswith("_HARNESS_STATE_DIR")), None)
    state_dir = env_dir or state_dir
    result = {}
    if not state_dir:
        return result
    sessions_dir = os.path.join(state_dir, "sessions")
    if not os.path.isdir(sessions_dir):
        return result
    for name in os.listdir(sessions_dir):
        if not name.endswith(".json"):
            continue
        try:
            data = json.load(open(os.path.join(sessions_dir, name), encoding="utf-8"))
        except (OSError, ValueError):
            continue
        branch = data.get("git_branch")
        if branch:
            result[branch] = {
                "slug": data.get("slug"),
                "ffBranch": data.get("ff_branch"),
                "scope": data.get("scope") or [],
                "worktree": data.get("worktree"),
                "createdAt": data.get("created_at"),
            }
    return result


# ---------------------------------------------------------------- Claude Code conversations

def pid_alive(pid):
    try:
        os.kill(int(pid), 0)
        return True
    except (OSError, ValueError, TypeError):
        return False


def transcript_tail(cwd, session_id):
    encoded = re.sub(r"[^A-Za-z0-9]", "-", cwd or "")
    path = os.path.join(HOME, ".claude", "projects", encoded, f"{session_id}.jsonl")
    try:
        size = os.path.getsize(path)
        with open(path, "rb") as fh:
            fh.seek(max(0, size - 262_144))
            chunk = fh.read().decode("utf-8", "replace")
    except OSError:
        return {}
    for line in reversed(chunk.splitlines()):
        if '"gitBranch"' not in line:
            continue
        try:
            row = json.loads(line)
        except ValueError:
            continue
        if row.get("gitBranch") or row.get("cwd"):
            return {"gitBranch": row.get("gitBranch"), "cwd": row.get("cwd"), "at": row.get("timestamp")}
    return {}


# The mission-band plugin, where installed, leaves a card per conversation: what it is building,
# its sprint and its stories. Read for open conversations only; a missing or partial card is none.
MISSION_DIR = os.path.join(HOME, ".claude", "mission-band", "sessions")
MISSION_STATUSES = ("todo", "doing", "done", "blocked")


def mission_card(session_id):
    if not session_id:
        return None
    try:
        data = json.load(open(os.path.join(MISSION_DIR, f"{session_id}.json"), encoding="utf-8"))
    except (OSError, ValueError):
        return None
    if not isinstance(data, dict) or data.get("sessionId") != session_id:
        return None
    stories = [
        {"id": str(x.get("id", ""))[:24], "title": str(x.get("title", ""))[:100], "status": x.get("status")}
        for x in (data.get("stories") or [])[:30]
        if isinstance(x, dict) and x.get("status") in MISSION_STATUSES
    ]
    stale = data.get("staleTurns")
    return {
        "feature": str(data.get("feature") or "")[:80],
        "ref": str(data.get("ref") or "")[:40],
        "source": str(data.get("source") or "")[:200],
        "sprint": str(data.get("sprint") or "—")[:40],
        "summary": str(data.get("summary") or "")[:300],
        "emblem": str(data.get("emblem") or "🧭")[:8],
        "stories": stories,
        "updatedAgo": ago(data.get("updatedAt")),
        "staleTurns": stale if isinstance(stale, int) else 0,
    }


# ---------------------------------------------------------------- identification emoji
#
# Every open conversation, in any project, has an emoji no other open one has, and its title in the
# pane is that emoji + its title. mission-band picks the emoji and puts it in the conversation's real
# title (its hooks/emoji.ts holds the same rule: change one, change both). The pane applies the rule
# again, so a conversation without mission-band, or two that picked at the same moment, still show
# apart.
#
# Each open conversation claims an emoji, with when it started using it:
#   1. ~/.claude/mission-band/emoji/<sessionId>.json, {emoji, since}, written by mission-band;
#   2. else the emoji its name starts with, since nameSince (else startedAt);
#   3. else none.
# In order of that time (tie: sessionId) the first keeps it; one asking for a taken emoji, or for none,
# gets the first free one of EMOJI_POOL from a place taken from its sessionId.

EMOJI_POOL = [
    "🦊", "🐙", "🦉", "🐝", "🦋", "🐢", "🐬", "🦄", "🍄", "🌵", "🌻", "🍉", "🍋", "🍒", "🥑", "🎈",
    "🎯", "🎲", "🎸", "🎨", "🧩", "🪁", "🚀", "🛸", "⛵", "🚲", "🏰", "🗿", "🌋", "🌈", "⚡", "🔥",
    "💎", "🔔", "📦", "🧲", "🔭", "🧪", "🪐", "🌙", "⭐", "🍀", "🌊", "🐳", "🦀", "🐞", "🦜", "🐧",
    "🦒", "🦓", "🐘", "🦔", "🐌", "🍩", "🧁", "🍕", "🥨", "🧀", "🍓", "🫐", "🥥", "🎃", "🪴", "🌲",
]
EMOJI_DIR = os.path.join(HOME, ".claude", "mission-band", "emoji")


def emoji_norm(e):
    return (e or "").replace("\ufe0f", "").strip()


def utf16_len(text):
    return len(text.encode("utf-16-le")) // 2


def leading_emoji(name):
    """The emoji a title starts with: its first piece before a space, short, with no ASCII letter or
    digit and some symbol in it. hooks/emoji.ts in mission-band has the same rule."""
    token = (name or "").strip().split(" ")[0]
    if not token or utf16_len(token) > 12 or re.search(r"[A-Za-z0-9]", token):
        return ""
    return token if any(ord(ch) >= 0x2190 for ch in token) else ""


def strip_emoji(name):
    e = leading_emoji(name)
    return (name or "").strip()[len(e):].strip() if e else (name or "").strip()


def chat_emojis(claims):
    """claims: [(sessionId, emoji, since)] -> {sessionId: emoji}, no emoji twice."""
    inf = float("inf")
    order = sorted(claims, key=lambda c: (c[2] if c[1] else inf, c[0]))
    taken, out = set(), {}
    for sid, emoji, _ in order:
        got = emoji if emoji and emoji_norm(emoji) not in taken else ""
        if not got:
            start = sum(ord(ch) for ch in sid) % len(EMOJI_POOL)
            got = next((EMOJI_POOL[(start + i) % len(EMOJI_POOL)] for i in range(len(EMOJI_POOL))
                        if emoji_norm(EMOJI_POOL[(start + i) % len(EMOJI_POOL)]) not in taken), EMOJI_POOL[start])
        taken.add(emoji_norm(got))
        out[sid] = got
    return out


def emoji_claim(data):
    sid = data.get("sessionId") or ""
    try:
        c = json.load(open(os.path.join(EMOJI_DIR, f"{sid}.json"), encoding="utf-8"))
        if isinstance(c, dict) and c.get("emoji") and isinstance(c.get("since"), (int, float)):
            return sid, str(c["emoji"]), c["since"]
    except (OSError, ValueError):
        pass
    since = data.get("nameSince") if isinstance(data.get("nameSince"), (int, float)) else data.get("startedAt")
    return sid, leading_emoji(data.get("name") or ""), since if isinstance(since, (int, float)) else float("inf")


def open_sessions():
    """Every open Claude conversation on this machine, as its ~/.claude/sessions/<pid>.json says."""
    folder = os.path.join(HOME, ".claude", "sessions")
    found = []
    if not os.path.isdir(folder):
        return found
    for name in os.listdir(folder):
        if not name.endswith(".json"):
            continue
        try:
            data = json.load(open(os.path.join(folder, name), encoding="utf-8"))
        except (OSError, ValueError):
            continue
        if isinstance(data, dict) and data.get("sessionId") and pid_alive(data.get("pid")):
            found.append(data)
    return found


def claude_sessions(roots, self_id):
    found = []
    every = open_sessions()
    emojis = chat_emojis([emoji_claim(d) for d in every])
    for data in every:
        cwd = data.get("cwd")
        tail = transcript_tail(cwd, data.get("sessionId"))
        where = [cwd, tail.get("cwd")]
        if not any(under(p, r) for p in where if p for r in roots):
            continue  # a conversation about another project stays out
        emoji = emojis.get(data.get("sessionId"), "")
        title = strip_emoji(data.get("name") or "") or (data.get("sessionId") or "")[:8]
        mission = mission_card(data.get("sessionId"))
        if mission:
            mission["emblem"] = emoji
        found.append({
            "sessionId": data.get("sessionId"),
            "emoji": emoji,
            "name": f"{emoji} {title}" if emoji else title,
            "status": data.get("status") or "unknown",
            "cwd": cwd,
            "lastCwd": tail.get("cwd"),
            "gitBranch": tail.get("gitBranch"),
            "lastAt": tail.get("at"),
            "isSelf": data.get("sessionId") == self_id,
            "mission": mission,
        })
    return found


# ---------------------------------------------------------------- conversation history per branch
#
# Every line of a Claude Code transcript carries the Git branch it was written on. An index of the
# project's transcripts (open and closed conversations) says which ones worked on each branch, under
# what title, and what was asked there. Transcripts only grow, so the index keeps a byte offset per
# file and reads only what was added since the last run.

BRANCH_FIELD = re.compile(r'"gitBranch":"([^"]*)"')
TS_FIELD = re.compile(r'"timestamp":"([^"]+)"')
PROMPTS_PER_BRANCH = 3

# A conversation's commits: a Bash call that runs `git commit`, then the hashes its output shows.
# `[branch abc1234] subject` is git's own line; a hash from a `git log` in the same call counts only
# when the commit's subject is in the command, which the snapshot checks against the real commit.
GIT_COMMIT = re.compile(r"\bgit\b(?:\s+-[Cc]\s+\S+)*\s+commit\b(?!-)")
COMMIT_LINE = re.compile(r"\[[^\]\s]+(?: \([^)]*\))? ([0-9a-f]{7,40})\]")
HASH_TOKEN = re.compile(r"(?<![0-9A-Za-z])([0-9a-f]{7,40})(?![0-9A-Za-z])")
COMMITS_PER_TRANSCRIPT = 400


def squash(text):
    return re.sub(r"\s+", " ", text or "").strip()


def tool_result_text(row, tool_id):
    for x in (row.get("message") or {}).get("content") or []:
        if not isinstance(x, dict) or x.get("type") != "tool_result" or x.get("tool_use_id") != tool_id:
            continue
        content = x.get("content")
        if isinstance(content, str):
            return content
        if isinstance(content, list):
            return "\n".join(y.get("text", "") for y in content if isinstance(y, dict))
    return ""


def note_commit_call(raw, entry):
    """A Bash call that commits: remember its id and the part of the command with the message."""
    if b'"tool_use"' not in raw or b"commit" not in raw:
        return
    try:
        row = json.loads(raw)
    except ValueError:
        return
    for x in (row.get("message") or {}).get("content") or []:
        if not isinstance(x, dict) or x.get("type") != "tool_use" or x.get("name") != "Bash":
            continue
        command = str((x.get("input") or {}).get("command") or "")
        m = GIT_COMMIT.search(command)
        if m and x.get("id"):
            pending = entry.setdefault("pending", {})
            pending[x["id"]] = squash(command[m.end(): m.end() + 1500])[:600]
            for old in list(pending)[:-5]:
                pending.pop(old, None)


def note_commit_result(raw, entry):
    pending = entry.get("pending") or {}
    hit = next((i for i in pending if i.encode() in raw), None)
    if not hit:
        return
    try:
        row = json.loads(raw)
    except ValueError:
        return
    snippet = pending.pop(hit)
    out = tool_result_text(row, hit)
    strong = set(COMMIT_LINE.findall(out))
    tokens = sorted(x for x in strong | set(HASH_TOKEN.findall(out)) if not x.isdigit())[:12]
    # No hash in the output (`git commit -q`): the message alone still names the commit, even rebased.
    for token in tokens or [""]:
        entry.setdefault("commits", []).append([token, token in strong, snippet])
    entry["commits"] = entry.get("commits", [])[-COMMITS_PER_TRANSCRIPT:]


def encoded_dir(path):
    return re.sub(r"[^A-Za-z0-9]", "-", path or "")


def prompt_text(row):
    if row.get("isMeta") or row.get("isSidechain") or row.get("isCompactSummary"):
        return None
    content = (row.get("message") or {}).get("content")
    if isinstance(content, str):
        text = content
    elif isinstance(content, list):
        if any(isinstance(x, dict) and x.get("type") == "tool_result" for x in content):
            return None
        text = " ".join(x.get("text", "") for x in content if isinstance(x, dict) and x.get("type") == "text")
    else:
        return None
    text = re.sub(r"\s+", " ", text).strip()
    if not text or text.startswith("<") or text.startswith("[Request interrupted") \
            or text.startswith("This session is being continued"):
        return None
    return text if len(text) <= 240 else text[:239] + "…"


def index_transcript(path, entry):
    try:
        size = os.path.getsize(path)
    except OSError:
        return None
    if entry and entry.get("offset") == size:
        return entry
    if not entry or size < entry.get("offset", 0):
        entry = {"offset": 0, "title": None, "custom": None, "branches": {}, "commits": [], "pending": {}}
    try:
        with open(path, "rb") as fh:
            fh.seek(entry["offset"])
            data = fh.read()
    except OSError:
        return entry
    end = data.rfind(b"\n")
    if end < 0:
        return entry
    entry["offset"] += end + 1
    for raw in data[: end + 1].split(b"\n"):
        if not raw:
            continue
        head = raw[:60]
        if b'"ai-title"' in head or b'"custom-title"' in head:
            try:
                row = json.loads(raw)
            except ValueError:
                continue
            if row.get("type") == "custom-title" and row.get("customTitle"):
                entry["custom"] = row["customTitle"]
            elif row.get("aiTitle"):
                entry["title"] = row["aiTitle"]
            continue
        note_commit_call(raw, entry)
        if entry.get("pending") and b'"tool_use_id"' in raw:
            note_commit_result(raw, entry)
        line = raw.decode("utf-8", "replace")
        m = BRANCH_FIELD.search(line)
        if not m or m.group(1) in ("", "HEAD"):
            continue
        b = entry["branches"].setdefault(m.group(1), {"n": 0, "first": None, "last": None, "prompts": []})
        b["n"] += 1
        ts = TS_FIELD.search(line)
        if ts:
            b["first"] = b["first"] or ts.group(1)
            b["last"] = ts.group(1)
        if len(b["prompts"]) < PROMPTS_PER_BRANCH and '"type":"user"' in line and '"tool_use_id"' not in line:
            try:
                text = prompt_text(json.loads(line))
            except ValueError:
                text = None
            # Short replies ("continue", "1. yes") say little about what the work is.
            if text and len(text) >= 30 and text not in b["prompts"]:
                b["prompts"].append(text)
    return entry


def conversation_history(main_root, worktree_paths, extra_cwds=()):
    """({branch: [{sessionId, title, prompts, first, last, lines}]}, {sessionId: [[hash, strong, command]]})
    from the project's transcripts."""
    projects = os.path.join(HOME, ".claude", "projects")
    dirs = set()
    for p in [main_root] + list(worktree_paths) + [c for c in extra_cwds if c]:
        for variant in {p, os.path.realpath(p)}:
            d = os.path.join(projects, encoded_dir(variant))
            if os.path.isdir(d):
                dirs.add(d)
    key = hashlib.sha1(main_root.encode()).hexdigest()[:12]
    cache_path = os.path.join(TMP, f"my-merge-radar-history-{key}.json")
    try:
        cache = json.load(open(cache_path, encoding="utf-8"))
        if cache.get("v") != 4:
            cache = {}
    except (OSError, ValueError):
        cache = {}
    files = cache.get("files", {})
    fresh = {}
    for d in sorted(dirs):
        for name in os.listdir(d):
            if not name.endswith(".jsonl"):
                continue
            path = os.path.join(d, name)
            entry = index_transcript(path, files.get(path))
            if entry:
                fresh[path] = entry
    try:
        tmp = cache_path + ".tmp"
        with open(tmp, "w", encoding="utf-8") as fh:
            json.dump({"v": 4, "files": fresh}, fh, ensure_ascii=False)
        os.replace(tmp, cache_path)
    except OSError:
        pass
    by_branch, commits = {}, {}
    for path, entry in fresh.items():
        session_id = os.path.basename(path)[: -len(".jsonl")]
        if entry.get("commits"):
            commits.setdefault(session_id, []).extend(entry["commits"])
        for branch, b in entry["branches"].items():
            by_branch.setdefault(branch, []).append({
                "sessionId": session_id,
                "title": entry.get("custom") or entry.get("title"),
                "prompts": b["prompts"],
                "first": b["first"],
                "last": b["last"],
                "lines": b["n"],
            })
    return by_branch, commits


def ago(iso):
    """'3 days ago' / 'há 3 dias' from an ISO timestamp."""
    try:
        then = calendar.timegm(time.strptime(iso[:19], "%Y-%m-%dT%H:%M:%S"))
    except (TypeError, ValueError):
        return ""
    secs = max(0, time.time() - then)
    for unit, size in (("day", 86400), ("hour", 3600), ("minute", 60)):
        if secs >= size:
            n = int(secs // size)
            return t(f"ago_{unit}", n=n)
    return t("ago_now")


def areas_touched(root, base, ref, dirty):
    """Folders the branch changes (committed and pending), the busiest first."""
    files = set(l for l in git_out(root, "diff", "--name-only", f"{base}...{ref}").splitlines() if l.strip())
    for line in dirty:
        path = line[3:].split(" -> ")[-1].strip().strip('"')
        if path:
            files.add(path)
    counts = {}
    for f in files:
        folder = os.path.dirname(f.rstrip("/")) or "."
        counts[folder] = counts.get(folder, 0) + 1
    top = sorted(counts.items(), key=lambda kv: (-kv[1], kv[0]))
    return {"files": len(files), "folders": [{"path": p, "files": n} for p, n in top[:6]], "more": max(0, len(top) - 6)}


# ---------------------------------------------------------------- cleanup triage

def days_since(iso):
    try:
        then = calendar.timegm(time.strptime(iso[:19], "%Y-%m-%dT%H:%M:%S"))
        # %(committerdate:iso-strict) carries the offset: undo it to compare in UTC.
        m = re.search(r"([+-])(\d\d):(\d\d)$", iso)
        if m:
            off = (int(m.group(2)) * 3600 + int(m.group(3)) * 60) * (1 if m.group(1) == "+" else -1)
            then -= off
    except (TypeError, ValueError):
        return None
    return max(0, int((time.time() - then) // 86400))


def cherry_counts(root, base, ref):
    """(commits whose change is not in base yet, total commits) by patch id, as `git cherry` sees them."""
    out = git_out(root, "cherry", base, ref)
    lines = [l for l in out.splitlines() if l[:1] in "+-"]
    return sum(1 for l in lines if l.startswith("+")), len(lines)


def triage(root, base, item):
    """Can this branch go? verdict: merged | equivalent | stale | keep, with the reasons."""
    days = days_since(item.get("date") or "")
    live = [s for s in item["sessions"] if not s["isSelf"]]
    reasons = []
    if item.get("merged") and not item["dirty"]:
        verdict = "merged"
        reasons.append(t("tri_merged", base=base))
    else:
        pending, total = cherry_counts(root, base, item["name"])
        if total and pending == 0 and not item["dirty"]:
            verdict = "equivalent"
            reasons.append(t("tri_equivalent", base=base))
        elif days is not None and not live and not item["dirty"] and \
                days >= (STALE_DAYS_REMOTE_ONLY if item.get("isRemote") else STALE_DAYS):
            verdict = "stale"
            reasons.append(t("tri_stale", n=days))
            if total and pending < total:
                reasons.append(t("tri_partial", n=total - pending, total=total, base=base))
        else:
            verdict = "keep"
            if days is not None:
                reasons.append(t("tri_recent", n=days))
            if live:
                reasons.append(t("tri_live"))
            if item["dirty"]:
                reasons.append(t("tri_dirty"))
    block = None
    if any(s["isSelf"] for s in item["sessions"]):
        block = t("tri_self")
    elif live:
        block = t("tri_live")
    elif item.get("worktree") and not item.get("isRemote"):
        block = t("tri_worktree")
    return {"verdict": verdict, "reasons": reasons, "days": days,
            "canDelete": verdict != "keep" and block is None, "deleteBlock": block}


# ---------------------------------------------------------------- epics ledger and version pulse
#
# An epic is a branch that was open (it had commits of its own) and then closed into the base:
# merged (its tip is in the base) or squashed (its changes are). The pane keeps a ledger of the
# branches it saw open, in Claude Code's store, and hands it to the collector on stdin; the
# collector says which ones closed since. Merge commits on the base count too, for branches
# merged while the pane was not looking. A version pulse is due every PULSE_THRESHOLD epics.

def is_ancestor(root, a, b):
    return bool(a and b) and git(root, "merge-base", "--is-ancestor", a, b)[0] == 0


def short_of(name, remote):
    return name.split("/", 1)[1] if remote and "/" in name else name


def update_ledger(root, base, ledger, active, now_iso):
    ledger = {"open": dict((ledger or {}).get("open") or {}), "closed": list((ledger or {}).get("closed") or [])}
    base_sha = git_out(root, "rev-parse", base)
    seen = {}
    for b in active:
        if b["ahead"] == 0:
            continue
        tip = git_out(root, "rev-parse", b["name"])
        sp = b.get("sprint") or {}
        old = ledger["open"].get(b["name"]) or {}
        seen[b["name"]] = {
            "tip": tip, "fork": git_out(root, "merge-base", base, b["name"]), "remote": bool(b.get("isRemote")),
            "firstSeen": old.get("firstSeen") or now_iso, "lastSeen": now_iso,
            "title": sp.get("title") or old.get("title"), "goal": sp.get("goal") or old.get("goal"),
        }
    open_short = {short_of(n, e["remote"]) for n, e in seen.items()}
    for name, e in ledger["open"].items():
        if name in seen:
            continue
        if short_of(name, e.get("remote")) in open_short:
            continue  # the same work lives on under its local or remote name
        how = None
        if is_ancestor(root, e.get("tip"), base_sha):
            how = "merge"
        else:
            pending, total = cherry_counts(root, base, e.get("tip") or "")
            if total and pending == 0:
                how = "squash"
        if how:
            ledger["closed"].append(dict(e, name=short_of(name, e.get("remote")), how=how, closedAt=now_iso, base=base_sha))
    ledger["open"] = seen
    ledger["closed"] = ledger["closed"][-200:]
    return ledger


def pulse_markers(main_root):
    folder = os.path.join(main_root, PULSE_DIR)
    found = []
    if not os.path.isdir(folder):
        return found
    for name in os.listdir(folder):
        if not name.endswith(".html"):
            continue
        try:
            head = open(os.path.join(folder, name), encoding="utf-8").read(8192)
        except OSError:
            continue
        m = PULSE_META.search(head)
        if not m:
            continue
        meta = dict(kv.split("=", 1) for kv in m.group(1).split(";") if "=" in kv)
        try:
            meta["n"] = int(meta.get("n", "0"))
        except ValueError:
            continue
        meta["file"] = f"{PULSE_DIR}/{name}"
        found.append(meta)
    return sorted(found, key=lambda x: x["n"])


SYNC_MERGE = r"Merge (remote-tracking )?branch '(origin/)?{base}'|Merge .*origin/{base}\b"


def merge_epics(root, base, since):
    """Branches merged into the base with a merge commit after `since` (first-parent history)."""
    if not since:
        return []
    sync = re.compile(SYNC_MERGE.format(base=re.escape(base)), re.I)
    out = git_out(root, "log", "--first-parent", "--merges", "--format=%H\x1f%P\x1f%s\x1f%cI", f"{since}..{base}")
    epics = []
    for line in out.splitlines():
        sha, parents, subject, date = (line.split("\x1f") + [""] * 4)[:4]
        ps = parents.split()
        if len(ps) < 2 or sync.search(subject) or is_ancestor(root, ps[1], ps[0]):
            continue
        m = re.search(r"Merge (?:remote-tracking )?branch '([^']+)'|bring (\S+) into|Merge pull request #\d+ from (\S+)", subject)
        name = next((g for g in (m.groups() if m else []) if g), None) or subject[:60]
        epics.append({"name": name, "tip": ps[1], "fork": git_out(root, "merge-base", ps[0], ps[1]),
                      "how": "merge-commit", "closedAt": date, "title": None, "goal": None, "merge": sha})
    return epics


def pulse_window(root, base, main_root, ledger):
    markers = pulse_markers(main_root)
    last = markers[-1] if markers else None
    since, kind, label = None, "none", None
    if last and git(root, "cat-file", "-e", f"{last.get('base', '')}^{{commit}}")[0] == 0:
        since, kind, label = last["base"], "pulse", last["file"]
    else:
        tag = git_out(root, "describe", "--tags", "--abbrev=0", base)
        if tag:
            since, kind, label = git_out(root, "rev-parse", f"{tag}^{{commit}}"), "tag", tag
    epics = []
    for e in (ledger or {}).get("closed") or []:
        tip = e.get("tip")
        if since and e.get("how") == "merge" and is_ancestor(root, tip, since):
            continue
        if kind == "pulse" and e.get("how") == "squash" and (e.get("closedAt") or "") <= (last.get("at") or ""):
            continue
        epics.append(e)
    for m in merge_epics(root, base, since):
        if any(is_ancestor(root, e.get("tip"), m["tip"]) for e in epics):
            continue
        epics.append(m)
    epics.sort(key=lambda e: e.get("closedAt") or "")
    commits = git_out(root, "rev-list", "--count", f"{since}..{base}" if since else base)
    return {
        "number": (last["n"] + 1) if last else 1,
        "since": {"kind": kind, "label": label, "sha": since[:9] if since else None},
        "sinceFull": since,
        "epics": [{"name": e["name"], "how": e["how"], "closedAt": e.get("closedAt"), "when": ago(e.get("closedAt")),
                   "title": e.get("title"), "goal": e.get("goal"), "tip": e.get("tip"), "fork": e.get("fork")}
                  for e in epics],
        "threshold": PULSE_THRESHOLD,
        "ready": len(epics) >= PULSE_THRESHOLD,
        "dir": PULSE_DIR,
        "lastFile": last["file"] if last else None,
        "commits": int(commits) if commits.isdigit() else 0,
    }


# Where a changed file belongs in a pulse report.
TEST_TYPES = [
    (r"(^|/)(test|spec)/(system|browser|features|e2e)/|(^|/)integration_test/|(^|/)e2e/|\.e2e\.", "system/E2E"),
    (r"(^|/)(test|spec)/(integration|requests|request|controllers|api)/", "integration"),
    (r"(^|/)(test|spec)/smoke/", "smoke"),
    (r"(^|/)(test|spec)/", "unit"),
    (r"(_test|_spec)\.\w+$|\.(test|spec)\.\w+$", "unit"),
]
SCREEN_RE = re.compile(r"(^|/)app/(views|components|javascript|assets/stylesheets)/|\.(erb|haml|slim|html|css|scss|tsx|jsx|vue|svelte)$|(^|/)lib/.*(pages|screens|widgets|components)/")
DOC_RE = re.compile(r"\.(md|mdx|rst|adoc)$|(^|/)docs?/")


def classify(path):
    for pattern, kind in TEST_TYPES:
        if re.search(pattern, path):
            return "test", kind
    if path.startswith(PULSE_DIR + "/"):
        return "pulse", None
    if DOC_RE.search(path):
        return "doc", None
    if SCREEN_RE.search(path):
        return "screen", None
    if re.search(r"(^|/)config/routes\.rb$|(^|/)routes?\.\w+$", path):
        return "route", None
    if re.search(r"(^|/)db/migrate/|/migrations?/", path):
        return "migration", None
    return "other", None


def files_section(root, rng):
    out = git_out(root, "diff", "--name-status", "--find-renames", rng)
    groups = {}
    for line in out.splitlines():
        parts = line.split("\t")
        if len(parts) < 2:
            continue
        status, path = parts[0][:1], parts[-1]
        kind, sub = classify(path)
        label = f"{path}" + (f"  [{sub}]" if sub else "")
        groups.setdefault(kind, []).append(f"{status} {label}")
    order = [("screen", "Screens / UI"), ("route", "Routes"), ("doc", "Documentation"), ("test", "Tests (type)"),
             ("migration", "Migrations"), ("other", "Other code")]
    parts = []
    for kind, title in order:
        items = groups.get(kind) or []
        if not items:
            continue
        shown = items if kind != "other" else items[:60]
        parts.append(f"#### {title} ({len(items)})\n" + "\n".join(f"- {x}" for x in shown)
                     + (f"\n- … {len(items) - len(shown)} more" if len(shown) < len(items) else ""))
    return "\n\n".join(parts) or "(no file changes)"


def pulse_facts(cwd, ledger):
    """The material for a version-pulse report, written as Markdown into the temp folder."""
    snap = snapshot(cwd, None, 10**9, ledger)
    if not snap.get("ok"):
        return snap
    root, base = snap["repo"]["mainRoot"], snap["repo"]["base"]
    p = snap["pulse"]
    since = p.get("sinceFull")
    head = git_out(root, "rev-parse", base)
    rng = f"{since}..{head}" if since else head
    out = [f"# Facts for version pulse {p['number']} of {snap['repo']['name']}",
           f"- Base branch: {base} at {head}",
           f"- Window: {('since ' + p['since']['kind'] + ' ' + str(p['since']['label'])) if since else 'whole history'} "
           f"({p['commits']} commit(s) on {base})",
           f"- Epics closed in the window: {len(p['epics'])} (threshold {p['threshold']})"]
    version = os.path.join(root, "VERSION")
    if os.path.isfile(version):
        try:
            out.append(f"- Project VERSION file: {open(version, encoding='utf-8').read().strip()}")
        except OSError:
            pass
    out.append(f"- Previous pulse report: {p['lastFile'] or 'none'}")
    manual = os.path.join(root, PULSE_DIR, "manual.html")
    out.append(f"- Cumulative manual: {PULSE_DIR}/manual.html ({'exists' if os.path.isfile(manual) else 'not created yet'})")
    for i, e in enumerate(p["epics"], 1):
        out.append(f"\n## Epic {i}: {e['name']} ({e['how']}, closed {e.get('closedAt') or '?'})")
        if e.get("title") or e.get("goal"):
            out.append(f"Sprint: {e.get('title') or ''} — goal: {e.get('goal') or '?'}")
        tip, fork = e.get("tip"), e.get("fork")
        if tip and git(root, "cat-file", "-e", f"{tip}^{{commit}}")[0] == 0:
            erng = f"{fork}..{tip}" if fork else tip
            log = git_out(root, "log", "--format=- %h %s%n%w(0,4,4)%b", "-n40", erng)
            out.append("### Commits\n" + re.sub(r"\n{2,}", "\n", log))
            out.append("### Files\n" + files_section(root, erng if fork else f"{tip}~1..{tip}"))
        else:
            out.append("(the epic's commits are no longer in this repository)")
    out.append(f"\n## Everything that changed on {base} in the window (includes direct commits)")
    log = git_out(root, "log", "--first-parent", "--format=- %h %cs %s", "-n150", rng)
    out.append("### Commits (first-parent, newest first)\n" + log)
    out.append("### Files\n" + (files_section(root, rng) if since else "(whole history: read the repository)"))
    key = hashlib.sha1(root.encode()).hexdigest()[:12]
    path = os.path.join(TMP, f"my-merge-radar-pulse-{key}-{p['number']}.md")
    try:
        with open(path, "w", encoding="utf-8") as fh:
            fh.write("\n".join(out) + "\n")
    except OSError as exc:
        return {"ok": False, "error": str(exc)}
    marker = f"n={p['number']};base={head};at={time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())}"
    return {"ok": True, "path": path, "number": p["number"], "marker": marker, "dir": PULSE_DIR,
            "epics": len(p["epics"]), "root": root, "lastFile": p["lastFile"]}


# ---------------------------------------------------------------- commits of one branch, for a model

def branch_commits(cwd, branch):
    info = repo_info(cwd)
    if not info:
        return {"ok": False, "error": t("not_repo", cwd=cwd)}
    root, base = info["mainRoot"], info["base"]
    out = git_out(root, "log", f"-n{MAX_COMMITS_PER_BRANCH}", "--format=\x1e%h\x1f%s\x1f%b\x1f", "--name-status",
                  f"{base}..{branch}")
    items = []
    for chunk in out.split("\x1e"):
        if not chunk.strip():
            continue
        fields = chunk.split("\x1f")
        if len(fields) < 4:
            continue
        short, subject, body, files = fields[0].strip(), fields[1], fields[2].strip(), fields[3]
        names = [l for l in files.strip().splitlines() if l.strip()]
        items.append({"short": short, "subject": subject, "body": body[:600], "files": names[:25], "more": max(0, len(names) - 25)})
    parts = [f"Branch: {branch} (base {base}); {len(items)} commit(s), newest first."]
    sp = None
    try:
        sp = sprint_status(root, base, branch, branch.split("/", 1)[1] if branch.startswith("origin/") else branch, None)
    except Exception:  # noqa: BLE001 - the sprint is optional context
        sp = None
    if sp and (sp.get("title") or sp.get("goal")):
        parts.append(f"Sprint: {sp.get('title') or ''} — goal: {sp.get('goal') or '?'}")
    for c in items:
        files = "\n".join(f"    {f}" for f in c["files"]) + (f"\n    … {c['more']} more" if c["more"] else "")
        body = ("\n  body: " + c["body"].replace("\n", " ")) if c["body"] else ""
        parts.append(f"- {c['short']}: {c['subject']}{body}\n  files:\n{files}")
    return {"ok": True, "branch": branch, "shorts": [c["short"] for c in items], "context": "\n".join(parts)[:30000]}


# ---------------------------------------------------------------- FlutterFlow (optional)

def flutterflow(main_root, ttl):
    config = os.path.join(main_root, ".flutterflow", "config.yaml")
    if not os.path.isfile(config):
        return None
    info = {"available": True, "active": None, "open": [], "closedCount": 0, "error": None, "fetchedAt": None, "head": None}
    try:
        m = re.search(r"^head_commit_id:\s*(\S+)", open(config, encoding="utf-8").read(), re.M)
        info["head"] = m.group(1) if m else None
    except OSError:
        pass
    key = hashlib.sha1(main_root.encode()).hexdigest()[:12]
    cache = os.path.join(TMP, f"my-merge-radar-ff-{key}.json")
    try:
        cached = json.load(open(cache, encoding="utf-8"))
        if time.time() - cached.get("ts", 0) < ttl:
            info.update(cached["data"])
            return info
    except (OSError, ValueError, KeyError):
        pass
    # Never run the CLI inside the repository: it rewrites .flutterflow/config.yaml and upgrades
    # its SDK there. Run it in a minimal copy under the temp folder, created once.
    sandbox = os.path.join(TMP, f"my-merge-radar-ff-sandbox-{key}")
    try:
        os.makedirs(os.path.join(sandbox, ".flutterflow"), exist_ok=True)
        for rel in (os.path.join(".flutterflow", "config.yaml"), "pubspec.yaml"):
            dst = os.path.join(sandbox, rel)
            if not os.path.exists(dst):
                with open(os.path.join(main_root, rel), "rb") as src, open(dst, "wb") as out_fh:
                    out_fh.write(src.read())
    except OSError as exc:
        info["error"] = clean_md(t("ff_sandbox", err=exc), 160)
        return info
    code, out, err = run(["flutterflow", "ai", "branch", "list"], sandbox, timeout=120)
    if code != 0:
        text = (err or out or "").strip()
        info["error"] = clean_md(text.splitlines()[-1] if text else t("failed"), 160)
        return info
    branches = []
    for line in out.splitlines():
        m = re.match(r"^(\*)?\s*\[?([^\[\]]+?)\]?\s*(\[closed\])?\s*\((\w+)\)\s*$", line)
        if not m:
            continue
        branches.append({"name": m.group(2).strip(), "id": m.group(4), "active": bool(m.group(1)),
                         "closed": bool(m.group(3))})
    data = {
        "active": next((b["name"] for b in branches if b["active"]), None),
        "open": [b for b in branches if not b["closed"]],
        "closedCount": sum(1 for b in branches if b["closed"]),
        "fetchedAt": time.strftime("%H:%M"),
    }
    try:
        json.dump({"ts": time.time(), "data": data}, open(cache, "w", encoding="utf-8"))
    except OSError:
        pass
    info.update(data)
    return info


# ---------------------------------------------------------------- publications
#
# Which commit each environment runs, as the repository itself records it (nothing is asked to a
# server). For each environment, the first of:
#   1. a tag or branch named after it: `pilot`, `production`, `deploy/staging`, `origin/prod`...
#   2. the newest commit of the base whose title says it was published and names the published
#      commit: "docs: pilot published with image main-dddbb43".
# The newest version tag in the base (v1.2.3) is listed too.

ENVIRONMENTS = {
    "pilot": r"pilot|piloto",
    "production": r"production|produção|producao|prod",
    "staging": r"staging|homologação|homologacao",
}
PUBLISHED_RE = re.compile(
    r"\b(published|deployed|publicad[oa]|publica[çc][ãa]o|implantad[oa]|implanta[çc][ãa]o|no ar)\b", re.I)
NOT_PUBLISHED_RE = re.compile(
    r"\b(?:(?:not|não|nao)\s+(?:\w+\s+)?(?:published|deployed|publicad[oa]|implantad[oa])"
    r"|sem\s+(?:publica[çc][ãa]o|implanta[çc][ãa]o))\b", re.I)
IMAGE_RE = re.compile(r"(?<![0-9A-Za-z])((?:[\w.]+-)*)([0-9a-f]{7,40})(?![0-9A-Za-z])")
VERSION_TAG = re.compile(r"v?\d+\.\d+(?:\.\d+)?")
PUBLISH_LOG = 2000


def commit_of(root, name):
    return git_out(root, "rev-parse", "--verify", "--quiet", f"{name}^{{commit}}")


def published_environment(subject):
    """The environment a publishing title records: the one named nearest to the word that says it was
    published. "Piloto já só tem os modos Rascunho e Produção · docs: pilot published..." records the
    pilot only; "Produção" there is a mode of the product, not where it was published."""
    marks = [m.start() for m in PUBLISHED_RE.finditer(subject)]
    best = None
    for key, words in ENVIRONMENTS.items():
        for m in re.finditer(rf"\b(?:{words})\b", subject, re.I):
            gap = min(abs(m.start() - p) for p in marks)
            if best is None or gap < best[0]:
                best = (gap, key)
    return best[1] if best else None


def publications(root, base):
    found = {}
    refs = git_out(root, "for-each-ref", "--format=%(refname)\x1f%(refname:short)",
                   "refs/tags", "refs/heads", "refs/remotes")
    for line in refs.splitlines():
        full, _, short = line.partition("\x1f")
        for key, words in ENVIRONMENTS.items():
            if key not in found and short != base and re.fullmatch(rf"(?:{words})", full.rsplit("/", 1)[-1], re.I):
                sha = commit_of(root, full)
                if sha:
                    found[key] = {"sha": sha, "image": None, "source": "ref", "by": short,
                                  "when": when_text(git_out(root, "log", "-1", "--format=%cr", sha))}
    for line in git_out(root, "log", f"-n{PUBLISH_LOG}", "--format=%h\x1f%cr\x1f%s", base).splitlines():
        if len(found) == len(ENVIRONMENTS):
            break
        short, when, subject = (line.split("\x1f", 2) + ["", ""])[:3]
        if not PUBLISHED_RE.search(subject) or NOT_PUBLISHED_RE.search(subject):
            continue
        key = published_environment(subject)
        if not key or key in found:
            continue
        for prefix, token in IMAGE_RE.findall(subject):
            sha = commit_of(root, token)
            if sha:
                found[key] = {"sha": sha, "image": prefix + token if prefix else None,
                              "source": "commit", "by": short, "when": when_text(when)}
                break
    items = [dict(found[k], key=k, label=t(f"env_{k}")) for k in ENVIRONMENTS if k in found]
    for tag in git_out(root, "tag", "--merged", base, "--sort=-creatordate").splitlines():
        if VERSION_TAG.fullmatch(tag):
            sha = commit_of(root, f"refs/tags/{tag}")
            items.append({"key": "version", "label": tag, "sha": sha, "image": None, "source": "version", "by": tag,
                          "when": when_text(git_out(root, "log", "-1", "--format=%cr", sha))})
            break
    for p in items:
        p["short"] = git_out(root, "rev-parse", "--short", p["sha"])
        counts = git_out(root, "rev-list", "--left-right", "--count", f"{base}...{p['sha']}").split()
        # waiting: commits of the base it does not have yet; outside: commits it has that the base does not.
        p["waiting"], p["outside"] = (int(counts[0]), int(counts[1])) if len(counts) == 2 else (0, 0)
        code = git_out(root, "rev-list", "--count", "--no-merges", f"{p['sha']}..{base}", "--",
                       ".", ":(exclude)docs", ":(exclude,glob)**/*.md")
        p["waitingCode"] = int(code) if code.isdigit() else p["waiting"]
    return items


def mark_publications(root, rows, pubs):
    """Which publications sit on each commit of the graph, and which commits the first environment lacks."""
    env = next((p for p in pubs if p["source"] != "version"), None)
    has = set(git_out(root, "rev-list", env["sha"]).splitlines()) if env else set()
    for row in rows:
        row["live"] = [p["key"] for p in pubs if p["sha"] == row["sha"]]
        row["unpublished"] = bool(env) and row["sha"] not in has


# ---------------------------------------------------------------- graph

# A commit title in the radar's format starts with a plain-language sentence, then " · " and the
# project's technical title: "Agenda shows the month · feat(v3): calendar view (FF abc)".
SUBJECT_SPLIT = " · "


def split_subject(subject):
    human, sep, tech = (subject or "").partition(SUBJECT_SPLIT)
    if not sep or not human.strip() or not tech.strip():
        return None, None
    return human.strip(), tech.strip()


def mark_chats(root, rows, sessions, commits_by_session):
    """Which open conversation made each commit of the graph, and where each one is now."""
    by_full = {r["sha"]: r for r in rows}
    # A subject long enough to name one commit, found in a commit command's message, names that commit
    # also after a rebase changed its hash.
    by_subject = {}
    for r in rows:
        subject = squash(r["subject"])[:48]
        if len(subject) >= 16:
            by_subject.setdefault(subject, []).append(r)
    for s in sessions:
        sid = s["sessionId"]
        for token, strong, snippet in commits_by_session.get(sid, []):
            hits = []
            if token:
                row = next((r for x, r in by_full.items() if x.startswith(token)), None)
                if row and (strong or squash(row["subject"])[:48] in snippet):
                    hits.append(row)
            hits += [r for subject, rs in by_subject.items() if subject in snippet for r in rs]
            for row in hits:
                if sid not in row["chats"]:
                    row["chats"].append(sid)
        branch = s.get("gitBranch")
        if branch and branch != "HEAD":
            tip = git_out(root, "rev-parse", "--verify", "--quiet", branch)
            if tip in by_full and sid not in by_full[tip]["here"]:
                by_full[tip]["here"].append(sid)


# Every open conversation on the machine, whatever its project: working (since when, doing what),
# waiting for the person (a permission or a question, since when) or stopped (since when). The
# session file says busy or idle; mission-band, where installed, adds what the chat is doing in
# ~/.claude/mission-band/activity/<sessionId>.json.
ACTIVITY_DIR = os.path.join(HOME, ".claude", "mission-band", "activity")


def iso_ms(text):
    if not isinstance(text, str) or not text:
        return None
    try:
        return int(calendar.timegm(time.strptime(text[:19], "%Y-%m-%dT%H:%M:%S")) * 1000)
    except ValueError:
        return None


def agent_state(data, act):
    """(state, since ms, doing) from a session file and its activity record (or None)."""
    status_at = data.get("statusUpdatedAt") or data.get("updatedAt")
    act = act if isinstance(act, dict) else {}
    a_state, a_since, a_at = act.get("state"), iso_ms(act.get("since")), iso_ms(act.get("updatedAt"))
    doing = str(act.get("doing") or "")[:120] or None
    fresh = a_at is not None and (status_at is None or a_at >= status_at - 5000)
    if a_state in ("permission", "question") and fresh:
        return a_state, a_since, doing
    if data.get("status") == "idle":
        return "idle", status_at, doing if a_state == "idle" else None
    if a_state == "working":
        return "working", a_since or status_at, doing
    return "working", status_at, None


def agents(self_id):
    every = open_sessions()
    emojis = chat_emojis([emoji_claim(d) for d in every])
    out = []
    for data in every:
        sid = data.get("sessionId")
        try:
            act = json.load(open(os.path.join(ACTIVITY_DIR, f"{sid}.json"), encoding="utf-8"))
        except (OSError, ValueError):
            act = None
        state, since, doing = agent_state(data, act)
        emoji = emojis.get(sid, "")
        title = strip_emoji(data.get("name") or "") or (sid or "")[:8]
        mission = mission_card(sid) or {}
        now_story = next((x for x in mission.get("stories") or [] if x.get("status") == "blocked"), None) or \
            next((x for x in mission.get("stories") or [] if x.get("status") == "doing"), None)
        out.append({
            "sessionId": sid, "emoji": emoji, "title": title,
            "project": os.path.basename((data.get("cwd") or "").rstrip("/")),
            "state": state, "since": since, "doing": doing,
            "subagents": int((act or {}).get("subagents") or 0) if state == "working" else 0,
            "story": now_story.get("title") if now_story else None,
            "isSelf": sid == self_id,
        })
    # Longest running first; a chat with no start time goes last.
    out.sort(key=lambda a: (a["since"] is None, a["since"] or 0))
    return out


def chat_list(sessions):
    chats = []
    for i, s in enumerate(sorted(sessions, key=lambda x: x["sessionId"] or "")):
        m = s.get("mission") or {}
        chats.append({
            "sessionId": s["sessionId"], "name": s["name"], "emblem": s.get("emoji") or "",
            "feature": m.get("feature") or "", "branch": s.get("gitBranch"), "status": s["status"],
            "isSelf": s["isSelf"], "color": i,
        })
    return chats


def graph(root, base, refs, labels, n=None):
    fmt = "%H\x1f%P\x1f%h\x1f%s\x1f%cr\x1f%an"
    code, out, _ = git(root, "log", "--topo-order", f"--format={fmt}", f"-n{n or GRAPH_COMMITS}", base, *refs)
    if code != 0:
        return {"rows": [], "lanes": 0}
    commits = []
    for line in out.splitlines():
        sha, parents, short, subject, when, author = (line.split("\x1f") + [""] * 6)[:6]
        commits.append({"sha": sha, "parents": parents.split() if parents else [], "short": short,
                        "subject": subject, "when": when_text(when), "author": author})
    lanes = []
    rows = []
    for c in commits:
        hits = [i for i, s in enumerate(lanes) if s == c["sha"]]
        if hits:
            idx = hits[0]
        else:
            idx = lanes.index(None) if None in lanes else len(lanes)
            if idx == len(lanes):
                lanes.append(None)
        before = list(lanes)
        for i in hits[1:]:
            lanes[i] = None
        lanes[idx] = c["parents"][0] if c["parents"] else None
        new_lanes = set([idx]) if c["parents"] else set()
        for p in c["parents"][1:]:
            if p in lanes:
                new_lanes.add(lanes.index(p))
                continue
            slot = lanes.index(None) if None in lanes else len(lanes)
            if slot == len(lanes):
                lanes.append(p)
            else:
                lanes[slot] = p
            new_lanes.add(slot)
        while lanes and lanes[-1] is None:
            lanes.pop()
        human, tech = split_subject(c["subject"])
        rows.append({
            "sha": c["sha"], "short": c["short"], "subject": c["subject"], "human": human, "tech": tech,
            "when": c["when"], "author": c["author"], "chats": [], "here": [],
            "lane": idx, "refs": labels.get(c["sha"], []), "isMerge": len(c["parents"]) > 1,
            "_before": before, "_after": list(lanes), "_new": new_lanes, "_sha": c["sha"],
        })
    # segments between row r and row r+1: [lane it leaves from, lane it arrives at]
    for r, row in enumerate(rows):
        segs = []
        nxt = rows[r + 1] if r + 1 < len(rows) else None
        for j, s in enumerate(row["_after"]):
            if s is None:
                continue
            end = nxt["lane"] if nxt and s == nxt["_sha"] else j
            passes = j < len(row["_before"]) and row["_before"][j] == s and j != row["lane"]
            if j in row["_new"]:
                segs.append([row["lane"], end])
                if passes:
                    segs.append([j, end])
            else:
                segs.append([j, end])
        row["segs"] = segs
    for row in rows:
        for k in ("_before", "_after", "_new", "_sha"):
            row.pop(k, None)
    return {"rows": rows, "lanes": lane_width(rows)}


def lane_width(rows):
    width = 1
    for row in rows:
        width = max([width, row["lane"] + 1] + [max(a, b) + 1 for a, b in row["segs"]])
    return width


def reach_chats(the_graph, keep):
    """Cut the graph to `keep` rows, or further down to the latest commit of every open conversation in it.
    `reach` is how many rows that latest commit needs; one row more is kept, so the pane sees there is more."""
    rows = the_graph["rows"]
    first = {}
    for i, row in enumerate(rows):
        for sid in row["chats"]:
            first.setdefault(sid, i)
    reach = max(first.values()) + 1 if first else 0
    rows = rows[: max(keep, reach + 1)]
    return {"rows": rows, "lanes": lane_width(rows), "reach": reach}


# ---------------------------------------------------------------- snapshot

def snapshot(cwd, self_id, ff_ttl, ledger=None):
    info = repo_info(cwd)
    if not info:
        return {"ok": False, "error": t("not_repo", cwd=cwd)}
    root, base = info["mainRoot"], info["base"]
    wts = worktrees(root)
    local, remote_only = list_branches(root, base)
    harness = harness_sessions(root)
    sessions = claude_sessions([root] + list(wts.values()), self_id)
    check_sprints = uses_sprint_status(root, base)
    history, commits_by_session = conversation_history(root, wts.values(), [s["cwd"] for s in sessions])
    live = {s["sessionId"]: s for s in sessions}

    def sessions_for(branch, wt_path):
        return [s for s in sessions if s["gitBranch"] == branch
                or (wt_path and (under(s["cwd"], wt_path) or under(s["lastCwd"], wt_path)))]

    labels = {}
    for b in local + remote_only:
        labels.setdefault(git_out(root, "rev-parse", b["name"]), []).append(b["name"])

    active, merged, graph_refs = [], [], []
    for b in local + remote_only:
        name = b["name"]
        if name == base:
            continue
        counts = git_out(root, "rev-list", "--left-right", "--count", f"{base}...{name}").split()
        behind, ahead = (int(counts[0]), int(counts[1])) if len(counts) == 2 else (0, 0)
        item = dict(b)
        item.update({"ahead": ahead, "behind": behind, "merged": ahead == 0, "isRemote": bool(b.get("isRemote")),
                     "worktree": wts.get(name), "harness": harness.get(name),
                     "commits": [], "conflicts": [], "dirty": [], "sprint": None,
                     "description": None, "areas": None, "history": [], "historyMore": 0,
                     "blockers": [], "notes": [], "safe": False, "triage": None})
        item["sessions"] = sessions_for(name, wts.get(name))
        if item["worktree"] and os.path.isdir(item["worktree"]):
            out = git_out(item["worktree"], "status", "--porcelain=v1", "--untracked-files=normal")
            item["dirty"] = [l for l in out.splitlines() if l.strip()]
        # No commits of its own AND a clean worktree = already in the base. With pending files it is
        # work in progress that has not been committed yet: treating it as merged would lose work.
        if ahead == 0 and not item["dirty"]:
            item["triage"] = triage(root, base, item)
            merged.append(item)
            continue
        graph_refs.append(name)
        log = git_out(root, "log", "--format=%h\x1f%s\x1f%cr\x1f%an", f"-n{MAX_COMMITS_PER_BRANCH}", f"{base}..{name}")
        item["commits"] = [dict(zip(("short", "subject", "when", "author"), l.split("\x1f"))) for l in log.splitlines()]
        for c in item["commits"]:
            c["when"] = when_text(c.get("when", ""))

        conflict_error = None
        if behind > 0:
            code, out, err = git(root, "merge-tree", "--write-tree", "--name-only", "--no-messages", base, name, timeout=60)
            if code == 1:
                item["conflicts"] = [l for l in out.strip().splitlines()[1:] if l.strip()]
            elif code != 0:
                conflict_error = clean_md(err.strip() or "merge-tree", 120)

        short_name = name.split("/", 1)[1] if item["isRemote"] else name
        item["sprint"] = sprint_status(root, base, name, short_name, item["harness"], item["worktree"])
        item["description"] = clean_md(git_out(root, "config", "--get", f"branch.{short_name}.description"), 420) or None
        item["areas"] = areas_touched(root, base, name, item["dirty"])
        past = sorted(history.get(short_name, []), key=lambda h: (-h["lines"], h["last"] or ""))
        item["history"] = []
        for h in past[:4]:
            s_live = live.get(h["sessionId"])
            item["history"].append(dict(h, lastAgo=ago(h["last"]),
                                        name=s_live["name"] if s_live else None,
                                        status=s_live["status"] if s_live else "closed",
                                        isSelf=h["sessionId"] == self_id))
        item["historyMore"] = max(0, len(past) - 4)

        blockers, notes = [], []
        if ahead == 0:
            blockers.append(t("no_commits", n=len(item["dirty"])))
        if item["conflicts"]:
            blockers.append(t("conflict", base=base, n=len(item["conflicts"])))
        if conflict_error:
            blockers.append(t("merge_sim_failed", err=conflict_error))
        for s in item["sessions"]:
            if s["isSelf"]:
                continue
            state = t(s["status"]) if s["status"] in ("busy", "idle") else s["status"]
            blockers.append(t("active_session", name=s["name"], state=state))
        if item["dirty"]:
            blockers.append(t("dirty", n=len(item["dirty"])))
        sp = item["sprint"]
        if sp:
            if not sp["complete"]:
                blockers.append(t("sprint_open", stage=sp["etapa"] or t("no_stage")))
            if not sp["reviewed"]:
                blockers.append(t("not_reviewed", state=sp["a3"] or t("not_recorded")))
        elif check_sprints:
            blockers.append(t("no_sprint"))
        if behind:
            notes.append(t("behind", n=behind, base=base))
        if any(s["isSelf"] for s in item["sessions"]):
            notes.append(t("self_here"))
        if item["isRemote"]:
            notes.append(t("remote_only"))
        item["blockers"] = blockers
        item["notes"] = notes
        item["safe"] = not blockers
        item["triage"] = triage(root, base, item)
        active.append(item)

    active.sort(key=lambda b: b.get("date") or "", reverse=True)
    merged.sort(key=lambda b: b.get("date") or "", reverse=True)
    claimed = {s["sessionId"] for b in active for s in b["sessions"]}
    now_iso = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
    new_ledger = update_ledger(root, base, ledger, active, now_iso)
    pubs = publications(root, base)
    # A publication made from outside the base still gets its line in the graph.
    the_graph = graph(root, base, graph_refs + [p["sha"] for p in pubs if p["outside"]], labels,
                      max(GRAPH_COMMITS, GRAPH_REACH_CAP))
    mark_chats(root, the_graph["rows"], sessions, commits_by_session)
    the_graph = reach_chats(the_graph, GRAPH_COMMITS)
    mark_publications(root, the_graph["rows"], pubs)
    for item in merged:
        item["publishedIn"] = [p["key"] for p in pubs if p["source"] != "version" and is_ancestor(root, item["name"], p["sha"])]

    return {
        "ok": True,
        "repo": info,
        "base": {
            "name": base,
            "sha": git_out(root, "rev-parse", "--short", base),
            "when": when_text(git_out(root, "log", "-1", "--format=%cr", base)),
            "upstream": git_out(root, "for-each-ref", f"refs/heads/{base}", "--format=%(upstream:short) %(upstream:track)"),
            "sessions": [s for s in sessions if s["sessionId"] not in claimed and s["gitBranch"] in (base, None, "HEAD")],
        },
        "branches": active,
        "merged": merged,
        "graph": the_graph,
        "chats": chat_list(sessions),
        "agents": agents(self_id),
        "publications": pubs,
        "flutterflow": flutterflow(root, ff_ttl),
        "sessionsTotal": len(sessions),
        "generatedAt": time.strftime("%H:%M:%S"),
        "pulse": pulse_window(root, base, root, new_ledger),
        "ledger": new_ledger,
    }


def diff(cwd, branch):
    info = repo_info(cwd)
    if not info:
        return {"ok": False, "error": t("not_repo", cwd=cwd)}
    root, base = info["mainRoot"], info["base"]
    stat = git_out(root, "diff", "--stat=120", f"{base}...{branch}")
    code, patch, err = git(root, "diff", "--no-color", f"{base}...{branch}", timeout=60)
    if code != 0:
        return {"ok": False, "error": clean_md(err, 200)}
    truncated = len(patch) > DIFF_LIMIT
    if truncated:
        cut = patch.rfind("\ndiff --git", 0, DIFF_LIMIT)
        patch = patch[: cut + 1 if cut > 0 else DIFF_LIMIT]
    return {"ok": True, "branch": branch, "base": base, "stat": stat, "patch": patch, "truncated": truncated}


def commit_titles(cwd, shas):
    """What a model needs to give each commit a plain-language title: subject, body and files."""
    info = repo_info(cwd)
    if not info:
        return {"ok": False, "error": t("not_repo", cwd=cwd)}
    root = info["mainRoot"]
    parts, found = [], []
    for sha in shas[:40]:
        if not re.fullmatch(r"[0-9a-f]{7,40}", sha):
            continue
        out = git_out(root, "show", "-s", "--format=%H\x1f%s\x1f%b", sha)
        fields = out.split("\x1f")
        if len(fields) < 3:
            continue
        files = git_out(root, "show", "--format=", "--name-only", sha).splitlines()
        found.append(fields[0])
        body = squash(fields[2])[:500]
        listed = ", ".join(files[:12]) + (f" … {len(files) - 12} more" if len(files) > 12 else "")
        parts.append(f"- {fields[0]}: {fields[1]}" + (f"\n  body: {body}" if body else "") + f"\n  files: {listed}")
    return {"ok": True, "shas": found, "context": "\n".join(parts)[:40000]}


def about(cwd, branch):
    """Everything known about one branch, as plain text for a model to summarise."""
    snap = snapshot(cwd, None, 10**9)
    if not snap.get("ok"):
        return snap
    b = next((x for x in snap["branches"] if x["name"] == branch), None)
    if not b:
        return {"ok": False, "error": branch}
    root, base = snap["repo"]["mainRoot"], snap["repo"]["base"]
    parts = [f"Branch: {branch} (base {base}; {b['ahead']} commit(s) ahead, {b['behind']} behind; last commit {b['when']})"]
    if b.get("description"):
        parts.append(f"Branch description: {b['description']}")
    sp = b.get("sprint")
    if sp:
        for rel in [sp["path"], os.path.join(os.path.dirname(sp["path"]), "plan.md")]:
            text = None
            if b.get("worktree") and os.path.isfile(os.path.join(b["worktree"], rel)):
                try:
                    text = open(os.path.join(b["worktree"], rel), encoding="utf-8").read()
                except OSError:
                    text = None
            text = text or git_out(root, "show", f"{branch}:{rel}")
            if text:
                parts.append(f"--- {rel} (start) ---\n{text[:4000]}")
    if b.get("harness"):
        parts.append("Declared scope: " + ", ".join(b["harness"].get("scope") or []))
    if b["commits"]:
        parts.append("Commits (newest first):\n" + "\n".join(f"- {c['subject']}" for c in b["commits"]))
    stat = git_out(root, "diff", "--stat=100", f"{base}...{branch}")
    if stat:
        parts.append("Diff stat against base:\n" + "\n".join(stat.splitlines()[-40:]))
    if b["dirty"]:
        parts.append("Uncommitted files in the worktree:\n" + "\n".join(b["dirty"][:40]))
    for h in b.get("history", []):
        prompts = "\n".join(f"  > {p}" for p in h["prompts"])
        parts.append(f"Claude conversation \"{h.get('title') or h['sessionId'][:8]}\" ({h['status']}, last on this branch {h['lastAgo']}):\n{prompts}")
    return {"ok": True, "branch": branch, "context": "\n\n".join(parts)[:24000]}


def main(argv):
    global LANG, GRAPH_COMMITS
    if "--lang" in argv:
        LANG = "pt" if argv[argv.index("--lang") + 1].lower().startswith("pt") else "en"
    if len(argv) < 3:
        print(json.dumps({"ok": False, "error": t("usage")}))
        return
    cmd, cwd = argv[1], argv[2]
    ledger = None
    if "--ledger" in argv:
        try:
            ledger = json.loads(sys.stdin.read() or "null")
        except ValueError:
            ledger = None
    if "--graph" in argv:
        try:
            GRAPH_COMMITS = max(1, min(2000, int(argv[argv.index("--graph") + 1])))
        except (IndexError, ValueError):
            pass
    if cmd == "snapshot":
        self_id = argv[argv.index("--self") + 1] if "--self" in argv else None
        ttl = int(argv[argv.index("--ff-ttl") + 1]) if "--ff-ttl" in argv else 300
        print(json.dumps(snapshot(cwd, self_id, ttl, ledger), ensure_ascii=False))
    elif cmd == "pulse":
        print(json.dumps(pulse_facts(cwd, ledger), ensure_ascii=False))
    elif cmd == "commits" and len(argv) > 3 and not argv[3].startswith("--"):
        print(json.dumps(branch_commits(cwd, argv[3]), ensure_ascii=False))
    elif cmd == "titles":
        print(json.dumps(commit_titles(cwd, [a for a in argv[3:] if not a.startswith("--") and a not in ("en", "pt")]),
                         ensure_ascii=False))
    elif cmd == "about" and len(argv) > 3 and not argv[3].startswith("--"):
        print(json.dumps(about(cwd, argv[3]), ensure_ascii=False))
    elif cmd == "diff" and len(argv) > 3 and not argv[3].startswith("--"):
        print(json.dumps(diff(cwd, argv[3]), ensure_ascii=False))
    else:
        print(json.dumps({"ok": False, "error": t("unknown", cmd=cmd)}))


if __name__ == "__main__":
    main(sys.argv)
