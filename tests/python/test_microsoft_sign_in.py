import contextlib
import io
import json
import os
import sys
import tempfile
import unittest
from unittest.mock import patch
from urllib.parse import urlparse

import selenium.webdriver.support.wait
from selenium.common.exceptions import StaleElementReferenceException

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "scripts")))
import meetings_fetch
from fake_microsoft import ADMIN, DANA, EXPLORER, MICROSOFT, PAGES, PERMISSION, Microsoft, asked_for, graph_token

OMER = "omer@example.com"
MAIL = ("Mail.Read", "Calendars.Read", "User.Read")
MEETING = {"subject": "Acme planning", "start": {"dateTime": "2026-01-05T09:00:00", "timeZone": "UTC"}, "end": {"dateTime": "2026-01-05T10:00:00", "timeZone": "UTC"}}


class Graph:
    """Microsoft Graph with one meeting. It does not accept the tokens in `refused`. `busy`: so many requests are too many."""

    def __init__(self, *refused, busy=0):
        self.refused, self.asked, self.busy = refused, [], busy

    def get(self, address, headers, **_how):
        token = headers["Authorization"].split(" ")[1]
        self.asked.append((urlparse(address).path, token))
        if len(self.asked) <= self.busy:
            return Answer(429, {})
        return Answer(401, {}) if token in self.refused else Answer(200, {"value": [MEETING]})


class Answer:
    headers = {}

    def __init__(self, status_code, value):
        self.status_code, self.value = status_code, value

    def json(self):
        return self.value


class Program(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.profile = os.path.join(folder.name, "meetings-chrome-profile-0123456789abcdef")
        self.duo, self.graph = [], Graph()

    def run_program(self, site, *arguments, known=True, **environment):
        """The whole program, the way the app starts it. `known`: this browser has signed in as Dana before.
        The result: the exit code, the lines for the app, and the log."""
        os.makedirs(self.profile, exist_ok=True)
        if known:
            with open(os.path.join(self.profile, "hrs-account"), "w", encoding="utf-8") as file:
                file.write("account-of-" + DANA)

        def choose():
            self.duo.append(site.clock.passed)
            return "push", None

        said, log = io.StringIO(), io.StringIO()
        with contextlib.ExitStack() as stand_ins:
            for one in (
                patch.dict(os.environ, {"MS_USERNAME": DANA, "MS_PASSWORD": "invented", "MEETINGS_CHROME_PROFILE": self.profile, **environment}),
                patch.object(sys, "argv", ["meetings_fetch.py", "--browser", "chrome", *arguments]),
                patch.object(meetings_fetch, "time", site.clock), patch.object(selenium.webdriver.support.wait, "time", site.clock),
                patch.object(meetings_fetch, "build_driver", site.build), patch.object(meetings_fetch, "request_duo_action", choose),
                patch.object(meetings_fetch, "stop_with_the_app"), patch.object(meetings_fetch.requests, "get", self.graph.get), patch.object(meetings_fetch, "unattended", False),
                contextlib.redirect_stdout(said), contextlib.redirect_stderr(log),
            ):
                stand_ins.enter_context(one)
            try:
                code = meetings_fetch.main()
            finally:
                self.log = log.getvalue()
                self.assertTrue(all(browser.closed for browser in site.browsers), "a browser was left open")
                # Whatever happens: nobody but the person answers there. The program also survives an exception of a press, so this looks at the presses.
                self.assertEqual([press for press in site.pressed if press[0] in ("permission", "admin")], [])
                self.assertNotIn("invented-signature", self.log)
        return code, [json.loads(line) for line in said.getvalue().splitlines()], self.log

    def calendar(self, site, **how):
        code, lines, _log = self.run_program(site, "--headless", "--month", "2026-01", **how)
        self.assertEqual((code, [meeting["subject"] for meeting in lines[-1]["meetings"]]), (0, ["Acme planning"]))
        return lines


class Waits(Program):
    # The pages of a sign-in in their order, whether its window closes at the end, and the seconds from the start to the token: before the waits ended
    # early, and now. Loading a page takes 1.5 seconds and coming to the next one 1, in both.
    WAYS = [
        (("tile",), True, 37.5, 7.5),  # The second sync of a day.
        (("tile",), False, 61.5, 7.25),
        (("tile", "stay"), True, 55, 9),
        (("tile", "password"), True, 37, 8.75),
        (("tile", "duo"), True, 58, 15.5),
        (("tile", "duo", "stay"), True, 59.25, 16.75),
        (("tile", "frame"), True, 58, 15.5),
        (("user", "password"), True, 28.5, 8.75),
        (("user", "password", "stay"), True, 39, 10.25),
        (("user", "password", "duo"), True, 42, 16.75),
        (("user", "password", "duo", "stay"), True, 43.25, 18),
        (("user", "password", "stay", "duo"), True, 36.5, 18.25),
    ]
    PRESSED = {"tile": ("tile", "Dana Levi"), "user": ("user", "loginfmt"), "password": ("password", "passwd"), "stay": ("stay", "idSIButton9"),
               "duo": ("duo", "Send Me a Push"), "frame": ("duo", "Send Me a Push")}

    def test_the_seconds_from_the_start_to_the_token(self):
        for way, closes, before, now in self.WAYS:
            with self.subTest(way=way, closes=closes):
                site = Microsoft(*way, closes=closes)
                self.calendar(site)
                self.assertLessEqual(site.clock.passed, now)
                self.assertLess(now, before / 2 + 1)

    def test_the_same_steps_in_the_same_order(self):
        for way, closes, _before, _now in self.WAYS:
            with self.subTest(way=way, closes=closes):
                site = Microsoft(*way, closes=closes)
                self.calendar(site)
                # "Run query" asks Graph Explorer for a token. A page that has its answer is not counted twice.
                answered = list(dict.fromkeys((page, what.split("\n")[0]) for page, what in site.pressed if what != "Run query"))
                self.assertEqual(answered, [("explorer", "Sign in"), *(self.PRESSED[page] for page in way)])

    def test_a_page_is_answered_soon_after_it_came_but_not_in_its_first_moment(self):
        for way, closes, _before, _now in self.WAYS:
            with self.subTest(way=way, closes=closes):
                site = Microsoft(*way, closes=closes)
                self.calendar(site)
                for page, age in site.ages:
                    if page != "explorer":
                        self.assertTrue(0.25 <= age <= 2.5, (page, age))

    def test_slow_pages_and_pages_that_miss_a_press(self):
        for how in ({"delay": 8.25}, {"delay": 5, "deaf": 0.2}, {"covered": 1.2}, {"deaf": 1.2, "again": "counts"}):
            for way, closes, _before, _now in self.WAYS:
                if way[0] == "user" and ("deaf" in how and how["deaf"] > 1 or way[-2:] == ("stay", "duo")):
                    continue  # That did not work before either: what is typed goes in once.
                with self.subTest(way=way, closes=closes, **how):
                    self.calendar(Microsoft(*way, closes=closes, **how))

    def test_an_answer_that_a_page_missed_is_given_again(self):
        # DUO comes after it, so without the second answer nothing would.
        site = Microsoft("tile", "stay", "duo", deaf=1.2)
        self.calendar(site)
        self.assertEqual([page for page, _what in site.pressed if page != "explorer"], ["tile", "tile", "stay", "stay", "duo"])

    def test_the_longest_waits_stay_when_no_known_page_comes(self):
        site = Microsoft("tile", "nothing")
        with self.assertRaisesRegex(RuntimeError, "Failed to obtain Graph access token"):
            self.calendar(site)
        self.assertGreater(site.clock.passed, 130)

    def test_a_page_with_an_error_ends_the_wait_and_is_not_answered(self):
        for delay in (1, 4):
            site = Microsoft("user", "password", "wrong", delay=delay)
            with self.subTest(delay=delay), self.assertRaisesRegex(RuntimeError, "rejected the saved username or password"):
                self.calendar(site)
            self.assertLess(site.clock.passed, 5 + 3 * delay)
            self.assertNotIn("wrong", [page for page, _what in site.pressed])

    def test_what_an_organization_writes_on_its_pages_is_no_error(self):
        words = "<div>If your account is locked or you want to change your password, call the help desk.</div>"
        for pages in (("tile",), ("user",), ("password",), ("tile", "user", "password")):
            for way, closes, _before, _now in self.WAYS:
                with self.subTest(pages=pages, way=way, closes=closes):
                    self.calendar(Microsoft(*way, closes=closes, pages={name: PAGES[name] + words for name in pages}))

    def test_a_sign_in_that_graph_explorer_still_has(self):
        site = Microsoft("tile", "stay")
        self.calendar(site)
        pressed, passed, token = list(site.pressed), site.clock.passed, site.token
        self.calendar(site)
        self.assertEqual((site.pressed, site.token, site.commands), (pressed, token, []))
        self.assertLess(site.clock.passed - passed, 5)
        # After its end Graph Explorer has none any more.
        site.clock.sleep(3600)
        self.calendar(site)
        self.assertNotEqual(site.token, token)

    def test_graph_explorer_that_still_asks_for_a_token_gets_its_time(self):
        site = Microsoft()
        plain = site.explorer

        def explorer(window):
            plain(window)
            window.browser.log.append({"message": json.dumps({"message": {"method": "Network.requestWillBeSent", "params": {"request": {
                "url": "https://login.microsoftonline.com/common/oauth2/v2.0/token"}}}})})

        with patch.object(site, "explorer", explorer):
            self.calendar(site)
        self.assertGreater(site.clock.passed, 7.5 + 7)


class PermissionPage(Program):
    """Its button "Accept" has the id of "Next" on every other page. Only the person may press it."""

    def test_every_sign_of_the_page_is_enough(self):
        heading, other = '<div role="heading">%s</div>', "<div>Something in another language</div>"
        for expected, pages in {
            "permission": [
                PERMISSION, other + '<meta name="PageID" content="ConvergedConsent">', other + '<form action="https://login.microsoftonline.com/common/Consent/Set"></form>',
                other + '<a id="appDomainLinkToAppInfo">developer.microsoft.com</a>', heading % "Permissions requested", heading % "Permission requested by:", heading % "הרשאות מבוקשות",
                heading % "ההרשאות המבוקשות", heading % "AADSTS65001: The user or administrator has not consented to use the application.",
            ],
            "admin": [
                ADMIN, heading % "Need admin approval", heading % "Approval required", heading % "נדרש אישור של מנהל מערכת", heading % "AADSTS90094: The grant requires admin permission.",
                heading % "AADSTS900941: An administrator needs to approve.", heading % "This app needs permission to access resources that only an admin can grant.",
                PERMISSION + "<textarea></textarea>",
            ],
            "": [page for name, page in PAGES.items() if name not in ("permission", "admin")] + ["", heading % "You can change the permissions requested by an app later.", PAGES["user"] + "<textarea hidden></textarea>"],
        }.items():
            for page in pages:
                with self.subTest(expected=expected, page=page[:70]):
                    self.assertEqual(self.look_at(page), expected)
        # Graph Explorer has a list of permissions itself, and DUO asks for something else.
        for address in (EXPLORER, "https://api-demo.duosecurity.com/frame", "about:blank"):
            self.assertEqual(self.look_at(heading % "Permissions requested", address), "")

    def look_at(self, html, address=MICROSOFT):
        browser = Microsoft().build("chrome", True)
        browser.windows["main"].show("any", address, html)
        return meetings_fetch.permission_page(browser)

    def test_it_ends_the_sign_in_wherever_it_comes_and_nothing_on_it_is_pressed(self):
        for before in ((), ("tile",), ("user",), ("tile", "password"), ("user", "password"), ("tile", "stay"), ("user", "password", "stay"), ("tile", "duo"), ("user", "password", "duo"),
                       ("user", "password", "duo", "stay"), ("tile", "stay", "duo")):
            for page, words in (("permission", "asks for your permission before the calendar"), ("admin", "approval of an administrator")):
                for closes in (True, False):
                    with self.subTest(before=before, page=page):
                        site = Microsoft(*before, page, closes=closes)
                        with self.assertRaisesRegex(RuntimeError, words):
                            self.calendar(site)
                        self.assertLess(site.clock.passed, 25)
                        site = Microsoft(*before, page, closes=closes)
                        self.assertEqual(self.run_program(site, "--token", "--headless")[:2], (3, [{"problem": page}]))
                        self.assertLess(site.clock.passed, 25)

    def test_it_comes_in_the_moment_between_the_look_and_the_press(self):
        def new_page(page):
            page.window.show("permission", MICROSOFT, PERMISSION)

        def same_page(page):
            # Its button stays the same one, and only what it stands under changes.
            page.name = "permission"
            page.handle_starttag("a", [("id", "appDomainLinkToAppInfo")])

        for way, moment, comes in (
            (("tile", "stay"), "asks_to_stay_signed_in", new_page), (("tile", "stay"), "asks_to_stay_signed_in", same_page), (("tile", "stay"), "raise_for_permission_page", new_page),
            (("user", "password", "duo", "stay"), "has_stay_signed_in_marks", new_page), (("user", "password", "duo", "stay"), "has_stay_signed_in_marks", same_page),
        ):
            with self.subTest(way=way, moment=moment, comes=comes.__name__):
                site, real = Microsoft(*way), getattr(meetings_fetch, moment)

                def look(driver):
                    answer = real(driver)
                    if driver.handle == "popup" and driver.page.name == "stay" and site.clock.now > driver.page.since:
                        comes(driver.page)
                    return answer

                with patch.object(meetings_fetch, moment, look), self.assertRaisesRegex(RuntimeError, "asks for your permission"):
                    self.calendar(site)

    def test_a_page_that_says_later_that_only_an_administrator_can_allow_it(self):
        site = Microsoft("tile", "permission")
        browser = site.build("chrome", True)
        browser.windows["main"].show("permission", MICROSOFT, PERMISSION)
        site.clock.later(0.5, lambda: browser.windows["main"].show("admin", MICROSOFT, ADMIN))
        with patch.object(meetings_fetch, "time", site.clock), self.assertRaises(meetings_fetch.PermissionNeeded) as raised:
            meetings_fetch.raise_for_permission_page(browser)
        self.assertEqual(raised.exception.problem, "admin")

    def test_a_page_that_changes_is_no_answer(self):
        class Changing:
            current_url = MICROSOFT

            def find_element(self, *_what):
                raise StaleElementReferenceException()

        self.assertIsNone(meetings_fetch.raise_for_permission_page(Changing()))


class TokenMode(Program):
    def token(self, site, *arguments, **how):
        return self.run_program(site, "--token", *arguments, **how)[:2]

    def test_one_line_with_the_token_and_no_calendar(self):
        site = Microsoft("tile", scopes=MAIL)
        code, lines = self.token(site, "--need", "Mail.Read", "--headless")
        self.assertEqual(code, 0)
        self.assertEqual(lines, [{"token": site.token, "account": DANA, "expires": int(site.clock.now) + 3600, "scopes": list(MAIL)}])
        self.assertEqual(self.graph.asked, [])
        self.assertEqual([browser.headless for browser in site.browsers], [True])

    def test_a_token_without_the_permission(self):
        self.assertEqual(self.token(Microsoft("tile"), "--headless"), (3, [{"problem": "permission"}]))
        # Whoever may change mails may read them. The name alone, inside another one, is not enough.
        self.assertEqual(self.token(Microsoft("tile", scopes=("Mail.ReadWrite",)), "--headless")[0], 0)
        self.assertEqual(self.token(Microsoft("tile", scopes=("Mail.ReadBasic", "Mail.Read.Shared")), "--headless"), (3, [{"problem": "permission"}]))
        self.assertEqual(self.token(Microsoft("tile"), "--need", "Calendars.Read", "--headless")[0], 0)

    def test_only_the_saved_person(self):
        # The browser is signed in as Omer: a new sign-in with the saved name, in a browser without the old one.
        first = Microsoft("tile", name=OMER, tiles=(OMER,), scopes=MAIL)
        with self.assertRaisesRegex(RuntimeError, "another account than the saved user name"):
            self.token(first, "--headless", known=False)
        self.assertEqual(len(first.browsers), 2)
        self.assertNotIn(("tile", f"{OMER}\n{OMER}\nSigned in"), first.pressed)
        with self.assertRaisesRegex(RuntimeError, "Save your Microsoft user name"):
            self.token(Microsoft(), "--headless", MS_USERNAME="")

    def test_a_new_token_in_place_of_a_refused_one(self):
        for quiet in ((), ("--quiet",)):
            with self.subTest(quiet=quiet):
                site = Microsoft("tile", "stay", scopes=MAIL)
                self.token(site, "--headless")
                old = site.token
                self.assertEqual(self.token(site, "--headless", *quiet)[1][0]["token"], old)
                self.assertEqual(self.token(site, "--headless", "--renew", *quiet)[1][0]["token"], site.token)
                self.assertNotEqual(site.token, old)
        # Microsoft wants the password now. A quiet run does not type it.
        site.way = ("tile", "password")
        self.assertEqual(self.token(site, "--headless", "--renew", "--quiet"), (3, [{"problem": "person"}]))
        self.assertEqual(site.typed, [])

    def test_a_token_that_cannot_be_read(self):
        site = Microsoft("tile", scopes=MAIL)
        with patch.object(meetings_fetch, "obtain_graph_token_via_browser", return_value="EwB4A8l6BAAU-invented"), self.assertRaisesRegex(RuntimeError, "does not say what it may read"):
            self.token(site, "--headless")

    def test_what_does_not_go_together(self):
        for arguments in (("--ask",), ("--token", "--ask", "--headless"), ("--token", "--need", "Mail.Send"), ("--quiet",), ("--quiet", "--headless"), ("--quiet", "--token"), ("--quiet", "--token", "--ask"), ("--renew",)):
            with self.subTest(arguments=arguments), self.assertRaises(SystemExit) as end:
                self.run_program(Microsoft(), *arguments)
            self.assertEqual(end.exception.code, 2)


class Quiet(Program):
    """Nobody pressed for this sign-in and nobody waits for it. It takes what the open session gives, and ends where it would need the person."""

    NEEDED = (3, [{"problem": "person"}])

    def quiet(self, site, **how):
        result = self.run_program(site, "--token", "--headless", "--quiet", **how)[:2]
        # Whatever happens: nothing is typed, nothing is pressed on these pages, and nobody is asked.
        self.assertEqual((site.typed, [page for page, _what in site.pressed if page in ("user", "password", "duo")], self.duo), ([], [], []))
        self.assertEqual([browser.headless for browser in site.browsers], [True])
        return result

    def test_an_open_session_gives_the_token_in_the_same_steps_and_seconds(self):
        for way in (("tile",), ("tile", "stay"), ("stay",)):
            for closes in (True, False):
                with self.subTest(way=way, closes=closes):
                    plain, quiet = (Microsoft(*way, closes=closes, scopes=MAIL) for _ in range(2))
                    log = self.run_program(plain, "--token", "--headless")[2]
                    code, lines = self.quiet(quiet)
                    self.assertEqual((code, lines[0]["token"]), (0, quiet.token))
                    self.assertEqual((quiet.clock.passed, quiet.pressed, quiet.ages, self.log), (plain.clock.passed, plain.pressed, plain.ages, log))

    def test_it_ends_as_soon_as_the_person_is_needed(self):
        for way, page in (
            (("user", "password"), "user"), (("password",), "password"), (("tile", "password"), "password"), (("tile", "stay", "password"), "password"),
            (("duo",), "duo"), (("tile", "duo"), "duo"), (("tile", "stay", "duo"), "duo"), (("tile", "frame"), "frame"), (("tile", "stay", "frame"), "frame"),
        ):
            for delay in (1, 4, 9):
                with self.subTest(way=way, delay=delay):
                    site = Microsoft(*way, delay=delay)
                    self.assertEqual(self.quiet(site), self.NEEDED)
                    last = site.browsers[0].windows["popup"].page
                    self.assertEqual(last.name, page)
                    self.assertLessEqual(site.clock.now - last.since, 0.5)

    def test_a_page_that_comes_long_after_the_last_answer(self):
        for page in ("user", "password", "duo", "frame"):
            with self.subTest(page=page):
                site = Microsoft("tile", "nothing", page)

                def comes():
                    window = site.browsers[0].windows["popup"]
                    site.go(window, window.left, window.kind)

                site.clock.later(50, comes)
                self.assertEqual(self.quiet(site), self.NEEDED)
                self.assertLessEqual(site.clock.passed, 50.5)
                self.assertIn("Waiting for DUO approval and Microsoft redirect", self.log)

    def test_the_last_guard_when_the_look_at_a_page_misses_what_it_is(self):
        for way in (("user",), ("tile", "password"), ("tile", "duo"), ("tile", "frame")):
            with self.subTest(way=way), patch.object(meetings_fetch, "permission_page", return_value=""):
                self.assertEqual(self.quiet(Microsoft(*way)), self.NEEDED)

    def test_the_account_of_somebody_else_is_left_alone(self):
        # The next try would begin with the name and the password, in a browser that is no longer signed in.
        for known in (True, False):
            with self.subTest(known=known):
                self.assertEqual(self.quiet(Microsoft("tile", name=OMER, tiles=(OMER,), scopes=MAIL), known=known), self.NEEDED)
                self.assertTrue(os.path.isdir(self.profile))

    def test_a_missing_permission_is_told_as_always(self):
        for way, problem in ((("tile", "permission"), "permission"), (("tile", "admin"), "admin"), (("tile",), "permission")):
            with self.subTest(way=way):
                self.assertEqual(self.quiet(Microsoft(*way)), (3, [{"problem": problem}]))

    def test_its_browser_does_not_find_duo(self):
        # DUO sends the push of a person who used it before by itself when its page opens (duo.com/docs/universal-prompt).
        started = []
        for unattended in (False, True):
            with patch.object(meetings_fetch, "unattended", unattended), patch.object(meetings_fetch, "ChromeService"), \
                    patch.object(meetings_fetch, "discover_chrome_binary", return_value=None), patch.object(meetings_fetch, "discover_chromedriver", return_value=None), \
                    patch.object(meetings_fetch.webdriver, "Chrome") as chrome, patch.dict(os.environ, {"MEETINGS_CHROME_PROFILE": self.profile}):
                meetings_fetch.build_driver("chrome", True)
                started.append(chrome.call_args.kwargs["options"].arguments)
        self.assertEqual(started[1], [*started[0], "--host-resolver-rules=MAP *.duosecurity.com ^NOTFOUND"])


class Asking(Program):
    """The window in which the person answers Microsoft's question."""

    def ask(self, site, **how):
        return self.run_program(site, "--token", "--need", "Mail.Read", "--ask", **how)[:2]

    def test_accepted(self):
        site = Microsoft("tile", person=("accept", 40))
        code, lines = self.ask(site)
        self.assertEqual((code, lines[0]["account"], "Mail.Read" in lines[0]["scopes"]), (0, DANA, True))
        # The person's window comes first and goes with the answer. The sign-in as always follows out of sight.
        self.assertEqual([browser.headless for browser in site.browsers], [False, True])
        self.assertTrue(40 < site.clock.passed < 60, site.clock.passed)
        asked = asked_for(site.opens[0])
        self.assertEqual(urlparse(site.opens[0])[:3], ("https", "login.microsoftonline.com", "/common/oauth2/v2.0/authorize"))
        self.assertEqual(asked["scope"].split(), ["https://graph.microsoft.com/Mail.Read", "https://graph.microsoft.com/User.Read", "openid", "profile"])
        self.assertEqual((asked["client_id"], asked["redirect_uri"], asked["login_hint"]), (meetings_fetch.GRAPH_EXPLORER_CLIENT_ID, EXPLORER, DANA))
        self.assertEqual(len(site.opens), 2)
        # The window comes to the front when the person is needed, and only then.
        self.assertEqual([command for command in site.commands if command[1].startswith("Page.")], [("permission", "Page.bringToFront")])

    def test_one_answer_is_enough_when_the_browser_still_has_a_token_from_before(self):
        site = Microsoft("tile", "stay", person=("accept", 10))
        read = lambda: self.run_program(site, "--token", "--need", "Mail.Read", "--headless")[:2]
        self.calendar(site)
        old = site.token
        self.assertEqual(read(), (3, [{"problem": "permission"}]))
        code, lines = self.ask(site)
        self.assertEqual((code, lines[0].get("token"), "Mail.Read" in lines[0].get("scopes", ())), (0, site.token, True))
        self.assertNotEqual(site.token, old)
        self.assertEqual((self.duo, [browser.headless for browser in site.browsers].count(False)), ([], 1))
        # From now on nobody has to sign in, for the mail or for the calendar.
        pressed = list(site.pressed)
        self.assertEqual(read()[1][0]["token"], site.token)
        self.calendar(site)
        self.assertEqual(site.pressed, pressed)

    def test_without_an_accepted_permission_the_token_from_before_stays(self):
        for person, asked, problem in ((("decline", 10), ("permission",), "declined"), (None, ("admin",), "admin"), (("close", 5), ("permission",), "closed")):
            with self.subTest(problem=problem):
                site = Microsoft("tile", "stay", asked=asked, person=person)
                self.calendar(site)
                old, pressed = site.token, list(site.pressed)
                if problem == "closed":
                    with self.assertRaisesRegex(RuntimeError, "closed before an answer"):
                        self.ask(site)
                else:
                    self.assertEqual(self.ask(site), (3, [{"problem": problem}]))
                self.calendar(site)
                self.assertEqual((site.token, site.pressed), (old, pressed))

    def test_declined_or_left_to_an_administrator(self):
        for person, asked, problem in ((("decline", 10), ("permission",), "declined"), (None, ("admin",), "admin"), (None, ("tile", "admin"), "admin")):
            with self.subTest(problem=problem, asked=asked):
                site = Microsoft("tile", asked=asked, person=person)
                self.assertEqual(self.ask(site), (3, [{"problem": problem}]))
                self.assertEqual([browser.headless for browser in site.browsers], [False])
                self.assertLess(site.clock.passed, 20)

    def test_what_microsoft_sends_back(self):
        for ending, answer in {
            "#code=0.invented&state=1": "accepted", "?code=0.invented": "accepted", "": "accepted",
            "#error=access_denied&error_description=AADSTS65004%3a+User+declined": "declined", "?error=access_denied": "declined",
            "#error=access_denied&error_description=AADSTS90094%3a+The+grant+requires+admin+permission.": "admin",
            "#error=consent_required&error_description=AADSTS900941%3a+An+administrator+needs+to+approve.": "admin",
        }.items():
            self.assertEqual(meetings_fetch.answer_in_address(EXPLORER + ending), answer, ending)
        self.assertEqual(meetings_fetch.answer_in_address(MICROSOFT), "")
        with self.assertRaisesRegex(RuntimeError, r"could not ask for your permission \(AADSTS50105\)"):
            meetings_fetch.answer_in_address(EXPLORER + "#error=interaction_required&error_description=AADSTS50105%3a+Dana+Levi+is+not+assigned+to+a+role.")

    def test_no_answer(self):
        site = Microsoft("tile", person=None)
        with self.assertRaisesRegex(RuntimeError, "not answered in time"):
            self.ask(site)
        self.assertTrue(180 <= site.clock.passed < 190, site.clock.passed)
        for what in ("close", "quit"):
            for asked in (("permission",), ("duo", "permission")):
                site = Microsoft("tile", asked=asked, person=(what, 5))
                with self.subTest(what=what, asked=asked), self.assertRaisesRegex(RuntimeError, "closed before an answer"):
                    self.ask(site)
                self.assertLess(site.clock.passed, 12)

    def test_the_pages_before_the_question(self):
        for before in (("tile",), ("password",), ("user", "password"), ("password", "stay"), ("stay",), ("tile", "password", "stay")):
            with self.subTest(before=before):
                site = Microsoft("tile", asked=(*before, "permission"), person=("accept", 3))
                self.assertEqual(self.ask(site)[0], 0)
                self.assertEqual(list(dict.fromkeys(page for page, _what in site.pressed))[:len(before)], list(before))
                self.assertLess(site.clock.passed, 35)

    def test_the_person_answers_duo_in_their_window(self):
        for asked in (("duo", "permission"), ("tile", "duo", "permission"), ("password", "duo", "stay", "permission"), ("password", "duo")):
            with self.subTest(asked=asked):
                site = Microsoft("tile", asked=asked, person=("accept", 20), scopes=MAIL)
                self.assertEqual(self.ask(site)[0], 0)
                self.assertEqual(self.duo, [])
                self.assertNotIn("duo", [page for page, _what in site.pressed])
                self.assertIn("DUO asks for your approval. Answer in its window.", self.log)
                self.assertIn(("duo", "Page.bringToFront"), site.commands)

    def test_the_time_for_the_answer_begins_with_the_question(self):
        # 100 seconds for DUO, and 100 more for the question.
        site = Microsoft("tile", asked=("duo", "permission"), person=("accept", 100))
        self.assertEqual(self.ask(site)[0], 0)
        self.assertGreater(site.clock.passed, 200)

    def test_a_permission_that_is_there_already(self):
        site = Microsoft("tile", asked=(), scopes=MAIL)
        self.assertEqual(self.ask(site)[0], 0)
        self.assertLess(site.clock.passed, 15)

    def test_an_accepted_permission_that_the_token_does_not_have_yet(self):
        site = Microsoft("tile", asked=())
        self.calendar(site)
        self.assertEqual(self.ask(site), (3, [{"problem": "permission"}]))
        # One window and one sign-in after it, and no second try by itself.
        self.assertEqual([browser.headless for browser in site.browsers], [True, False, True])

    def test_only_the_account_of_somebody_else_is_offered(self):
        site = Microsoft("tile", asked=("tile", "permission"), tiles=(OMER,), person=("accept", 3))
        real, profiles = site.build, []

        def build(browser, headless):
            profiles.append(os.path.isdir(self.profile))
            if len(profiles) == 2:
                site.asked = ("password", "permission")  # A new browser, in which Microsoft knows nobody.
                site.tiles = (DANA,)
            os.makedirs(self.profile, exist_ok=True)
            return real(browser, headless)

        with patch.object(site, "build", build):
            self.assertEqual(self.ask(site, known=False)[0], 0)
        self.assertEqual(profiles, [True, False, True])
        self.assertEqual([browser.headless for browser in site.browsers], [False, False, True])


class GivenToken(Program):
    """The app still has a token from a moment ago, and the calendar needs no sign-in."""

    def test_it_is_used(self):
        given = graph_token(scopes=MAIL)
        site = Microsoft("tile")
        lines = self.calendar(site, GRAPH_ACCESS_TOKEN=given, MEETINGS_GIVE_SIGN_IN="1")
        self.assertEqual((site.browsers, len(lines)), ([], 1))
        self.assertEqual([token for _path, token in self.graph.asked], [given])

    def test_it_is_not_used(self):
        now = Microsoft().clock.now
        for reason, given in {
            "almost over": graph_token(exp=int(now) + 100), "over": graph_token(exp=int(now) - 5), "without the calendar": graph_token(scopes=("Mail.Read", "Calendars.ReadBasic")),
            "of another person": graph_token(OMER), "not readable": "EwB4A8l6BAAU-invented", "empty": "",
        }.items():
            with self.subTest(reason=reason):
                site = Microsoft("tile")
                self.graph.asked.clear()
                self.calendar(site, GRAPH_ACCESS_TOKEN=given)
                self.assertEqual(len(site.browsers), 1)
                self.assertEqual({token for path, token in self.graph.asked if path.endswith("calendarView")}, {site.token})

    def test_microsoft_does_not_accept_it_any_more(self):
        given = graph_token()
        self.graph = Graph(given)
        site = Microsoft("tile")
        lines = self.calendar(site, GRAPH_ACCESS_TOKEN=given, MEETINGS_GIVE_SIGN_IN="1")
        self.assertEqual([token for _path, token in self.graph.asked], [given, site.token])
        self.assertEqual(lines[0]["token"], site.token)
        # The app forgets it with this line (electron/ipc/meetings.ts).
        self.assertIn("\nMicrosoft no longer accepts the sign-in from before.", self.log)

    def test_the_browser_does_not_bring_back_what_microsoft_refused(self):
        site = Microsoft("tile", "stay")
        self.calendar(site)
        given = site.token
        self.graph = Graph(given)
        self.calendar(site, GRAPH_ACCESS_TOKEN=given)
        self.assertEqual([token for _path, token in self.graph.asked], [given, site.token])
        self.assertNotEqual(site.token, given)

    def test_a_refused_token_that_only_the_browser_still_has(self):
        # The app was started again and has none itself.
        site = Microsoft("tile", "stay")
        self.calendar(site)
        old = site.token
        self.graph = Graph(old)
        lines = self.calendar(site, MEETINGS_GIVE_SIGN_IN="1")
        self.assertEqual([token for _path, token in self.graph.asked], [old, site.token])
        self.assertEqual((lines[0]["token"], len(site.browsers)), (site.token, 3))

    def test_a_refused_sign_in_is_renewed_once_and_a_new_one_not_at_all(self):
        everything = type("Nothing", (Graph,), {"get": lambda self, address, headers, **_how: (self.asked.append(address), Answer(401, {}))[1]})
        for before, browsers in ((True, 2), (False, 1)):
            with self.subTest(before=before):
                site = Microsoft("tile", "stay", "duo")
                self.graph = Graph()
                if before:
                    self.calendar(site)
                    site.browsers.clear()
                self.duo.clear()
                self.graph = everything()
                with self.assertRaisesRegex(RuntimeError, r"failed \(401\)"):
                    self.calendar(site)
                self.assertEqual((len(site.browsers), len(self.graph.asked), len(self.duo)), (browsers, browsers, 1))

    def test_it_stays_while_microsoft_is_only_busy(self):
        given, site = graph_token(), Microsoft("tile")
        self.graph = Graph(busy=5)
        self.calendar(site, GRAPH_ACCESS_TOKEN=given)
        self.assertEqual(site.clock.passed, 1 + 2 + 4 + 8 + 8)
        self.graph = Graph(busy=100)
        with self.assertRaisesRegex(RuntimeError, r"failed \(429\)"):
            self.calendar(site, GRAPH_ACCESS_TOKEN=given)
        self.assertEqual((site.browsers, {token for _path, token in self.graph.asked}), ([], {given}))
        self.assertNotIn("no longer accepts", self.log)

    def test_no_browser_inherits_it(self):
        site = Microsoft("tile")
        real, seen = site.build, []

        def build(*how):
            seen.append(os.environ.get("GRAPH_ACCESS_TOKEN"))
            return real(*how)

        with patch.object(site, "build", build):
            self.calendar(site, GRAPH_ACCESS_TOKEN=graph_token(OMER))
        self.assertEqual(seen, [None])

    def test_a_new_sign_in_goes_to_the_app_when_it_asks_for_it(self):
        site = Microsoft("tile", scopes=MAIL)
        lines = self.calendar(site, MEETINGS_GIVE_SIGN_IN="1")
        self.assertEqual([sorted(line) for line in lines], [["account", "expires", "scopes", "token"], ["count", "meetings", "month"]])
        self.assertEqual((lines[0]["token"], lines[0]["scopes"]), (site.token, list(MAIL)))
        # An older app reads only the meetings.
        self.assertEqual(len(self.calendar(Microsoft("tile"))), 1)


if __name__ == "__main__":
    unittest.main()
