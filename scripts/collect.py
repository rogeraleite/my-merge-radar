#!/usr/bin/env python3
"""Collects the state of a Git repository's branches for the My Merge Radar pane.

Usage:
  collect.py snapshot <cwd> [--self <sessionId>] [--ff-ttl <seconds>] [--lang en|pt]
  collect.py diff <cwd> <branch> [--lang en|pt]

Read-only: nothing here changes the repository, its worktrees or FlutterFlow.
The merge simulation uses `git merge-tree --write-tree`, which writes loose
objects into Git's object store but touches no branch, index or file.
"""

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
    },
}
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
        item = {"name": short, "sha": sha, "date": date, "when": rel, "upstream": upstream, "track": track}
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

BRANCH_LINE = r"(?:Branch Git|Git branch):\*\*[^`]*`"
STAGE_RE = re.compile(r"^\s*-\s*\*\*(?:Etapa(?: atual)?|Stage|Current stage):\*\*\s*(.+)$", re.I)
DEPLOY_RE = re.compile(r"^\s*-\s*\*\*(?:Condição de deploy|Deploy condition|Deploy status):\*\*\s*(.+)$", re.I)
DONE_RE = re.compile(r"conclu|done|complete", re.I)
APPROVED_RE = re.compile(r"conclu|aprov|done|approved|complete", re.I)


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


def claude_sessions(roots, self_id):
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
        if not pid_alive(data.get("pid")):
            continue
        cwd = data.get("cwd")
        tail = transcript_tail(cwd, data.get("sessionId"))
        where = [cwd, tail.get("cwd")]
        if not any(under(p, r) for p in where if p for r in roots):
            continue  # a conversation about another project stays out
        found.append({
            "sessionId": data.get("sessionId"),
            "name": data.get("name") or (data.get("sessionId") or "")[:8],
            "status": data.get("status") or "unknown",
            "cwd": cwd,
            "lastCwd": tail.get("cwd"),
            "gitBranch": tail.get("gitBranch"),
            "lastAt": tail.get("at"),
            "isSelf": data.get("sessionId") == self_id,
        })
    return found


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


# ---------------------------------------------------------------- graph

def graph(root, base, refs, labels):
    fmt = "%H\x1f%P\x1f%h\x1f%s\x1f%cr\x1f%an"
    code, out, _ = git(root, "log", "--topo-order", f"--format={fmt}", f"-n{GRAPH_COMMITS}", base, *refs)
    if code != 0:
        return {"rows": [], "lanes": 0}
    commits = []
    for line in out.splitlines():
        sha, parents, short, subject, when, author = (line.split("\x1f") + [""] * 6)[:6]
        commits.append({"sha": sha, "parents": parents.split() if parents else [], "short": short,
                        "subject": subject, "when": when, "author": author})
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
        rows.append({
            "short": c["short"], "subject": c["subject"], "when": c["when"], "author": c["author"],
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
    width = 1
    for row in rows:
        width = max([width, row["lane"] + 1] + [max(a, b) + 1 for a, b in row["segs"]])
    for row in rows:
        for k in ("_before", "_after", "_new", "_sha"):
            row.pop(k, None)
    return {"rows": rows, "lanes": width}


# ---------------------------------------------------------------- snapshot

def snapshot(cwd, self_id, ff_ttl):
    info = repo_info(cwd)
    if not info:
        return {"ok": False, "error": t("not_repo", cwd=cwd)}
    root, base = info["mainRoot"], info["base"]
    wts = worktrees(root)
    local, remote_only = list_branches(root, base)
    harness = harness_sessions(root)
    sessions = claude_sessions([root] + list(wts.values()), self_id)
    check_sprints = uses_sprint_status(root, base)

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
                     "blockers": [], "notes": [], "safe": False})
        item["sessions"] = sessions_for(name, wts.get(name))
        if item["worktree"] and os.path.isdir(item["worktree"]):
            out = git_out(item["worktree"], "status", "--porcelain=v1", "--untracked-files=normal")
            item["dirty"] = [l for l in out.splitlines() if l.strip()]
        # No commits of its own AND a clean worktree = already in the base. With pending files it is
        # work in progress that has not been committed yet: treating it as merged would lose work.
        if ahead == 0 and not item["dirty"]:
            merged.append(item)
            continue
        graph_refs.append(name)
        log = git_out(root, "log", "--format=%h\x1f%s\x1f%cr\x1f%an", f"-n{MAX_COMMITS_PER_BRANCH}", f"{base}..{name}")
        item["commits"] = [dict(zip(("short", "subject", "when", "author"), l.split("\x1f"))) for l in log.splitlines()]

        conflict_error = None
        if behind > 0:
            code, out, err = git(root, "merge-tree", "--write-tree", "--name-only", "--no-messages", base, name, timeout=60)
            if code == 1:
                item["conflicts"] = [l for l in out.strip().splitlines()[1:] if l.strip()]
            elif code != 0:
                conflict_error = clean_md(err.strip() or "merge-tree", 120)

        short_name = name.split("/", 1)[1] if item["isRemote"] else name
        item["sprint"] = sprint_status(root, base, name, short_name, item["harness"], item["worktree"])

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
        active.append(item)

    active.sort(key=lambda b: b.get("date") or "", reverse=True)
    merged.sort(key=lambda b: b.get("date") or "", reverse=True)
    claimed = {s["sessionId"] for b in active for s in b["sessions"]}

    return {
        "ok": True,
        "repo": info,
        "base": {
            "name": base,
            "sha": git_out(root, "rev-parse", "--short", base),
            "when": git_out(root, "log", "-1", "--format=%cr", base),
            "upstream": git_out(root, "for-each-ref", f"refs/heads/{base}", "--format=%(upstream:short) %(upstream:track)"),
            "sessions": [s for s in sessions if s["sessionId"] not in claimed and s["gitBranch"] in (base, None, "HEAD")],
        },
        "branches": active,
        "merged": merged,
        "graph": graph(root, base, graph_refs, labels),
        "flutterflow": flutterflow(root, ff_ttl),
        "sessionsTotal": len(sessions),
        "generatedAt": time.strftime("%H:%M:%S"),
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


def main(argv):
    global LANG
    if "--lang" in argv:
        LANG = "pt" if argv[argv.index("--lang") + 1].lower().startswith("pt") else "en"
    if len(argv) < 3:
        print(json.dumps({"ok": False, "error": t("usage")}))
        return
    cmd, cwd = argv[1], argv[2]
    if cmd == "snapshot":
        self_id = argv[argv.index("--self") + 1] if "--self" in argv else None
        ttl = int(argv[argv.index("--ff-ttl") + 1]) if "--ff-ttl" in argv else 300
        print(json.dumps(snapshot(cwd, self_id, ttl), ensure_ascii=False))
    elif cmd == "diff" and len(argv) > 3 and not argv[3].startswith("--"):
        print(json.dumps(diff(cwd, argv[3]), ensure_ascii=False))
    else:
        print(json.dumps({"ok": False, "error": t("unknown", cmd=cmd)}))


if __name__ == "__main__":
    main(sys.argv)
