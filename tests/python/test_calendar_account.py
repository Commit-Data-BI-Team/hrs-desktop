import base64
import json
import os
import sys
import tempfile
import time
import unittest
from unittest.mock import patch

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "scripts")))
import meetings_fetch


def token(**claims):
    parts = [{"alg": "RS256"}, {"aud": "https://graph.microsoft.com", "scp": "Calendars.Read", "exp": int(time.time()) + 3600, **claims}]
    return ".".join([base64.urlsafe_b64encode(json.dumps(part).encode()).decode().rstrip("=") for part in parts] + ["invented-signature"])


DANA = token(upn="Dana@example.invalid", oid="account-1")
NOAM = token(upn="noam@example.invalid", oid="account-2")


class Me:
    status_code = 200

    def __init__(self, value):
        self.value = value

    def json(self):
        return self.value


class SavedUser(unittest.TestCase):
    """The browser stays signed in. Only the calendar of the user in Settings may be read with it."""

    def sync(self, user, answers, me=None):
        """`answers`: what each sign-in gives. The result: the token, and with which profile each sign-in was started."""
        started = []

        def sign_in(_browser, _headless, anybody):
            started.append((sorted(os.listdir(self.profile)) if os.path.isdir(self.profile) else [], anybody))
            os.makedirs(self.profile, exist_ok=True)
            return answers[len(started) - 1]

        with patch.dict(os.environ, {"MS_USERNAME": user, "MEETINGS_CHROME_PROFILE": self.profile}), \
                patch.object(meetings_fetch, "sign_in_with_browser", sign_in), \
                patch.object(meetings_fetch.requests, "get", return_value=Me(me)):
            return meetings_fetch.obtain_graph_token_via_browser("chrome", True), started

    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.profile = os.path.join(folder.name, "meetings-chrome-profile-0123456789abcdef")
        os.mkdir(self.profile)
        open(os.path.join(self.profile, "Cookies"), "w").close()

    def test_the_browser_of_the_saved_user_is_kept(self):
        self.assertEqual(self.sync("dana@example.invalid", [(DANA, False)]), (DANA, [(["Cookies"], False)]))
        self.assertEqual(self.sync("dana@example.invalid", [(DANA, False)]), (DANA, [(["Cookies", "hrs-account"], True)]))

    def test_the_calendar_of_another_person_is_never_read(self):
        # Also when only the account of somebody else is offered, and no token was taken.
        for other in ((DANA, False), (None, False)):
            self.setUp()
            self.assertEqual(self.sync("noam@example.invalid", [other, (NOAM, True)]), (NOAM, [(["Cookies"], False), ([], True)]))
        self.setUp()
        with self.assertRaisesRegex(RuntimeError, "calendar of another account"):
            self.sync("noam@example.invalid", [(DANA, False), (DANA, False)])
        self.assertFalse(os.path.exists(self.profile))

    def test_a_user_name_that_is_not_the_name_of_the_account(self):
        mail, readable = "D.Example@example.invalid", {"id": "account-1", "userPrincipalName": "dana@example.invalid"}
        # Microsoft tells the e-mail address.
        self.assertEqual(self.sync(mail.lower(), [(DANA, False)], {**readable, "mail": mail})[0], DANA)
        # Nothing tells it: one new sign-in with that name, and from then on the account is known.
        self.setUp()
        self.assertEqual(len(self.sync(mail, [(DANA, False), (DANA, True)], readable)[1]), 2)
        self.assertEqual(self.sync(mail, [(DANA, False)], readable), (DANA, [(["hrs-account"], True)]))
        self.assertEqual(self.sync(mail, [(DANA, False)], None), (DANA, [(["hrs-account"], True)]))
        self.assertEqual(len(self.sync(mail, [(NOAM, False), (DANA, True)], None)[1]), 2)

    def test_only_the_tile_of_the_saved_user_is_chosen(self):
        class Tile:
            def __init__(self, text):
                self.text, self.clicked = text, False

            def click(self):
                self.clicked = True

        class Page:
            def find_elements(self, _by, _selector):
                return tiles

        for name, chosen in (("Dana@example.invalid", 0), ("ana@example.invalid", 1), ("noam@example.invalid", None)):
            tiles = [Tile("Dana Example\ndana@example.invalid\nSigned in"), Tile("ana@example.invalid"), Tile("Use another account")]
            self.assertEqual(meetings_fetch.try_select_account_tile(Page(), name, True), chosen is not None)
            self.assertEqual([tile.clicked for tile in tiles], [index == chosen for index in range(3)])


if __name__ == "__main__":
    unittest.main()
