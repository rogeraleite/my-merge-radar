"""python3 -m unittest scripts/test_collect.py"""
import os
import subprocess
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import collect  # noqa: E402


class Publications(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = tmp.name
        self.git("init", "-q", "-b", "main")

    def git(self, *args):
        return subprocess.run(
            ["git", "-c", "user.name=T", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", *args],
            cwd=self.root, check=True, capture_output=True, text=True).stdout.strip()

    def commit(self, subject, path="app.txt"):
        full = os.path.join(self.root, path)
        os.makedirs(os.path.dirname(full), exist_ok=True)
        with open(full, "a", encoding="utf-8") as fh:
            fh.write(subject + "\n")
        self.git("add", path)
        self.git("commit", "-qm", subject)
        return self.git("rev-parse", "HEAD")

    def pubs(self):
        return {p["key"]: p for p in collect.publications(self.root, "main")}

    def test_none_recorded(self):
        self.commit("feat: pilot screen")
        self.assertEqual(self.pubs(), {})

    def test_newest_commit_that_records_it(self):
        old = self.commit("feat: one")
        self.commit(f"docs: pilot published with image main-{old[:7]}", "docs/log.md")
        live = self.commit("feat: two")
        self.commit(f"Tela nova já está no piloto · docs: pilot published with image main-{live[:7]}", "docs/log.md")
        new = self.commit("feat: three")
        self.commit(f"docs: pilot not published yet, main-{new[:7]} waits", "docs/log.md")
        pilot = self.pubs()["pilot"]
        self.assertEqual((pilot["sha"], pilot["image"]), (live, f"main-{live[:7]}"))
        self.assertEqual((pilot["waiting"], pilot["waitingCode"], pilot["outside"]), (3, 1, 0))

        rows = collect.graph(self.root, "main", [], {})["rows"]
        collect.mark_publications(self.root, rows, [pilot])
        self.assertEqual([r["sha"] for r in rows if r["live"]], [live])
        self.assertEqual([r["unpublished"] for r in rows], [True, True, True, False, False, False])

    def test_the_noun_publicacao_records_it_too(self):
        live = self.commit("feat: one")
        self.commit(f"Piloto recebe a tela nova · docs(delivery): publicação main-{live[:7]} (release v92)", "docs/log.md")
        later = self.commit("feat: two")
        self.commit(f"Tela pronta no piloto · docs: sem publicação de main-{later[:7]}", "docs/log.md")
        pilot = self.pubs()["pilot"]
        self.assertEqual((pilot["sha"], pilot["image"]), (live, f"main-{live[:7]}"))

    def test_an_environment_named_only_in_passing_is_not_published(self):
        live = self.commit("feat: one")
        self.commit(f"Piloto já só tem os modos Rascunho e Produção · docs: pilot published with image main-{live[:7]}",
                    "docs/log.md")
        pubs = self.pubs()
        self.assertEqual(pubs["pilot"]["sha"], live)
        self.assertNotIn("production", pubs)

    def test_a_hash_that_is_no_commit_is_ignored(self):
        self.commit("docs: production deployed with image main-1234567")
        self.assertEqual(self.pubs(), {})

    def test_a_ref_wins_and_the_version_tag_is_listed(self):
        one = self.commit("feat: one")
        self.git("tag", "deploy/production")
        self.git("tag", "v1.0.0")
        two = self.commit("feat: two")
        self.commit(f"docs: production published with image main-{two[:7]}")
        pubs = self.pubs()
        self.assertEqual((pubs["production"]["sha"], pubs["production"]["by"]), (one, "deploy/production"))
        self.assertEqual((pubs["version"]["label"], pubs["version"]["sha"]), ("v1.0.0", one))


class ReachChats(unittest.TestCase):
    def rows(self, n, chats):
        return [{"lane": 0, "segs": [[0, 0]], "chats": chats.get(i, [])} for i in range(n)]

    def test_keeps_the_asked_rows_when_every_chat_is_above(self):
        g = collect.reach_chats({"rows": self.rows(300, {3: ["a"]}), "lanes": 1}, 61)
        self.assertEqual((len(g["rows"]), g["reach"]), (61, 4))

    def test_reaches_down_to_the_latest_commit_of_each_chat(self):
        # Chat a's latest commit is row 5; chat b's is row 150 (its older one at 200 does not count).
        g = collect.reach_chats({"rows": self.rows(300, {5: ["a"], 150: ["b"], 200: ["b"]}), "lanes": 1}, 61)
        self.assertEqual((len(g["rows"]), g["reach"]), (152, 151))

    def test_no_chat_no_reach(self):
        g = collect.reach_chats({"rows": self.rows(10, {}), "lanes": 1}, 61)
        self.assertEqual((len(g["rows"]), g["reach"]), (10, 0))

if __name__ == "__main__":
    unittest.main()


class AgentState(unittest.TestCase):
    def test_permission_wins_while_fresh(self):
        data = {"status": "idle", "statusUpdatedAt": 1798000000000}
        act = {"state": "permission", "since": "2026-12-23T10:00:00Z", "updatedAt": "2026-12-23T10:00:00Z", "doing": "quer rodar git push"}
        state, since, doing = collect.agent_state(data, act)
        self.assertEqual((state, doing), ("permission", "quer rodar git push"))
        self.assertEqual(since, collect.iso_ms("2026-12-23T10:00:00Z"))

    def test_old_question_gives_way_to_idle(self):
        data = {"status": "idle", "statusUpdatedAt": collect.iso_ms("2026-12-23T11:00:00Z")}
        act = {"state": "question", "since": "2026-12-23T10:00:00Z", "updatedAt": "2026-12-23T10:00:00Z"}
        self.assertEqual(collect.agent_state(data, act)[:2], ("idle", collect.iso_ms("2026-12-23T11:00:00Z")))

    def test_working_since_the_turn_started(self):
        data = {"status": "busy", "statusUpdatedAt": collect.iso_ms("2026-12-23T10:05:00Z")}
        act = {"state": "working", "since": "2026-12-23T10:00:00Z", "updatedAt": "2026-12-23T10:06:00Z", "doing": "Roda os testes"}
        self.assertEqual(collect.agent_state(data, act), ("working", collect.iso_ms("2026-12-23T10:00:00Z"), "Roda os testes"))

    def test_without_mission_band(self):
        data = {"status": "busy", "statusUpdatedAt": 5}
        self.assertEqual(collect.agent_state(data, None), ("working", 5, None))


class WhenText(unittest.TestCase):
    def tearDown(self):
        collect.LANG = "en"

    def test_english_stays_as_git_writes_it(self):
        self.assertEqual(collect.when_text("41 minutes ago"), "41 minutes ago")

    def test_portuguese(self):
        collect.LANG = "pt"
        self.assertEqual(collect.when_text("41 minutes ago"), "há 41 minutos")
        self.assertEqual(collect.when_text("1 hour ago"), "há 1 hora")
        self.assertEqual(collect.when_text("2 weeks ago"), "há 2 semanas")
        self.assertEqual(collect.when_text("2 years, 1 month ago"), "há 2 anos e 1 mês")
        self.assertEqual(collect.when_text("in the future"), "no futuro")
        self.assertEqual(collect.when_text(""), "")

    def test_publication_dates_in_portuguese(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        run = lambda *a: subprocess.run(
            ["git", "-c", "user.name=T", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", *a],
            cwd=tmp.name, check=True, capture_output=True, text=True).stdout.strip()
        run("init", "-q", "-b", "main")
        run("commit", "-q", "--allow-empty", "-m", "feat: one")
        sha = run("rev-parse", "--short", "HEAD")
        run("commit", "-q", "--allow-empty", "-m", f"docs: pilot published with image main-{sha}")
        collect.LANG = "pt"
        pilot = collect.publications(tmp.name, "main")[0]
        self.assertTrue(pilot["when"].startswith("há "), pilot["when"])
