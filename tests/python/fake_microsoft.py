"""Microsoft's sign-in without Microsoft and without a browser: pages as HTML, windows, and a clock that moves only while the program waits.

What the pages carry comes from public code that signs in to them: Microsoft's own tests (idSIButton9 and idBtn_Back on every page, also "Accept" and
"Cancel" of the permission page; appDomainLinkToAppInfo; kmsiTitle), and aws-azure-login (KmsiDescription, fields that are there but out of sight).
"""
import base64
import json
import os
import re
import time
from html.parser import HTMLParser
from urllib.parse import parse_qs, urlparse

from selenium.common.exceptions import (
    ElementClickInterceptedException,
    ElementNotInteractableException,
    NoSuchElementException,
    NoSuchWindowException,
    StaleElementReferenceException,
    WebDriverException,
)
from selenium.webdriver.common.by import By
from selenium.webdriver.common.keys import Keys

EXPLORER = "https://developer.microsoft.com/en-us/graph/graph-explorer"
MICROSOFT = "https://login.microsoftonline.com/common/oauth2/v2.0/authorize?redirect_uri=https%3A%2F%2Fdeveloper.microsoft.com"
DANA = "dana@example.com"


class Clock:
    """`later`: what happens after so many seconds, whatever the program does meanwhile."""

    def __init__(self):
        self.now = self.began = float(int(time.time()))
        self.plans = []

    def time(self):
        return self.now

    monotonic = time

    @property
    def passed(self):
        return self.now - self.began

    def later(self, seconds, action):
        self.plans.append((self.now + seconds, action))

    def sleep(self, seconds):
        until = self.now + seconds
        while due := [plan for plan in self.plans if plan[0] <= until]:
            plan = min(due, key=lambda one: one[0])
            self.plans.remove(plan)
            self.now = max(self.now, plan[0])
            plan[1]()
        self.now = until


def graph_token(name=DANA, scopes=("Calendars.Read", "User.Read"), exp=None, **claims):
    part = lambda value: base64.urlsafe_b64encode(json.dumps(value).encode()).decode().rstrip("=")
    exp = int(time.time()) + 3600 if exp is None else exp
    return ".".join([part({"alg": "RS256", "typ": "JWT"}), part({"aud": "https://graph.microsoft.com", "upn": name, "oid": "account-of-" + name.lower(), "scp": " ".join(scopes), "exp": exp, **claims}), "invented-signature"])


# The pages.

class Node:
    def __init__(self, page, tag, attrs, parent):
        self.page, self.tag, self.attrs, self.parent, self.parts = page, tag, attrs, parent, []

    def here(self):
        # A page that was left takes its elements with it, and its frames.
        window, around = self.page.window, self.page.window.around
        if window.page is not self.page or around and around.window.page is not around:
            raise StaleElementReferenceException()
        return self

    def above(self):
        node = self.parent
        while node:
            yield node
            node = node.parent

    def shown(self):
        return not any("hidden" in node.attrs or node.attrs.get("type") == "hidden" or "moveOffScreen" in node.attrs.get("class", "") for node in (self, *self.above()))

    @property
    def text(self):
        self.here()
        return "\n".join(filter(None, (part if isinstance(part, str) else part.text if part.shown() else "" for part in self.parts)))

    def is_displayed(self):
        return self.here().shown()

    def is_enabled(self):
        return "disabled" not in self.here().attrs

    def get_attribute(self, name):
        return self.here().attrs.get(name)

    def clear(self):
        self.here().attrs["value"] = ""

    def click(self):
        if not self.here().shown():
            raise ElementNotInteractableException()
        self.page.window.browser.site.pressed_on(self.page, self)

    def send_keys(self, *keys):
        if not self.here().shown():
            raise ElementNotInteractableException()
        for key in keys:
            if key == Keys.RETURN:
                self.page.window.browser.site.pressed_on(self.page, self, by_key=True)
            else:
                self.page.window.browser.site.typed.append(self.page.name)
                self.attrs["value"] = self.attrs.get("value", "") + key


class Page(HTMLParser):
    def __init__(self, window, name, address, html, title=""):
        super().__init__()
        self.window, self.name, self.address, self.title, self.nodes = window, name, address, title, []
        self.since, self.left = window.browser.site.clock.now, False
        self.root = self.last = Node(self, "body", {}, None)
        self.nodes.append(self.root)
        self.feed(html)

    def handle_starttag(self, tag, attrs):
        node = Node(self, tag, {name: value or "" for name, value in attrs}, self.last)
        self.last.parts.append(node)
        self.nodes.append(node)
        if tag not in ("input", "meta", "br", "img"):
            self.last = node

    def handle_endtag(self, _tag):
        self.last = self.last.parent

    def handle_data(self, data):
        if data.strip():
            self.last.parts.append(data.strip())

    def find(self, by, what):
        if by == By.XPATH:
            return self.by_path(what)
        how = {By.NAME: "[name='%s']", By.ID: "#%s", By.TAG_NAME: "%s", By.CSS_SELECTOR: "%s"}[by] % what
        ways = [re.findall(r"(?:\[[^\]]*\]|[^\s>\[])+|>", way) for way in re.split(r",(?![^\[]*\])", how)]
        return [node for node in self.nodes if any(fits(node, way) for way in ways)]

    def by_path(self, path):
        if path.startswith("//button["):
            words = re.findall(r"contains\(\., '([^']+)'\)", path)
            return [node for node in self.nodes if node.tag == "button" and any(word in node.text for word in words)]
        name = re.search(r"'([^' ]+@[^' ]+)'", path)
        if not name:
            return []
        exact = lambda text: text if path.startswith("//*") else text.lower()
        with_name = [node for node in self.nodes if any(isinstance(part, str) and name[1] in exact(part) for part in node.parts)]
        return list(dict.fromkeys(tile for node in with_name for tile in node.above() if tile.attrs.get("role") == "button"))


def fits(node, steps):
    """Whether this node is what a CSS selector means. Only what the program uses."""
    *before, last = steps
    for tag, mark, word, name, sign, value, any_case, place in re.findall(r"^([a-z]+)|([#.])([\w-]+)|\[([\w-]+)(?:(\*?=)'([^']*)'( i)?)?\]|:nth-child\((\d+)\)", last):
        found = node.attrs.get(name, "") if name else ""
        if any_case:
            found, value = found.lower(), value.lower()
        if (tag and node.tag != tag or mark == "#" and node.attrs.get("id") != word or mark == "." and word not in node.attrs.get("class", "").split()
                or name and (name not in node.attrs or sign == "=" and found != value or sign == "*=" and value not in found)
                or place and (not node.parent or [part for part in node.parent.parts if isinstance(part, Node)][int(place) - 1:int(place)] != [node])):
            return False
    if not before:
        return True
    if before[-1] == ">":
        return bool(node.parent) and fits(node.parent, before[:-1])
    return any(fits(above, before) for above in node.above())


# The browser.

class Window:
    """Also a frame, with the page `around` it. `turn`: a page that is still on its way does not come any more when another one was asked for after it."""

    def __init__(self, browser, around=None):
        self.browser, self.around, self.page, self.turn = browser, around, None, 0

    def show(self, name, address, html, title=""):
        self.page = Page(self, name, address, html, title)


class Browser:
    """What the program uses of Selenium's driver."""

    def __init__(self, site, headless):
        self.site, self.headless, self.log, self.frames, self.closed, self.gone = site, headless, [], [], False, False
        self.windows = {"main": Window(self)}
        self.handle, self.switch_to = "main", self

    @property
    def page(self):
        if self.gone:
            raise WebDriverException("disconnected: not connected to DevTools")
        if self.handle not in self.windows:
            raise NoSuchWindowException()
        return self.frames[-1] if self.frames else self.windows[self.handle].page

    @property
    def window_handles(self):
        return list(self.windows)

    @property
    def current_url(self):
        self.page
        return self.windows[self.handle].page.address

    @property
    def title(self):
        self.page
        return self.windows[self.handle].page.title

    def window(self, handle):
        if handle not in self.windows:
            raise NoSuchWindowException()
        self.handle, self.frames = handle, []

    def default_content(self):
        self.page
        self.frames = []

    def frame(self, node):
        node.here()
        if not hasattr(node, "inside"):
            node.inside = Window(self, node.page)
            node.inside.show("duo", node.attrs["src"], self.site.pages["duo"])
        self.frames.append(node.inside.page)

    def parent_frame(self):
        self.frames = self.frames[:-1]

    def find_elements(self, by, what):
        return self.page.find(by, what)

    def find_element(self, by, what):
        found = self.page.find(by, what)
        if not found:
            raise NoSuchElementException()
        return found[0]

    def execute_script(self, _script, *_values):
        self.page
        return []

    execute_async_script = execute_script

    def execute_cdp_cmd(self, command, more):
        self.site.commands.append((self.page.name if self.page else "", command))
        if command == "Storage.clearDataForOrigin" and more["origin"] == "https://developer.microsoft.com" and "local_storage" in more["storageTypes"].split(","):
            self.site.token = None
        return {}

    def get_log(self, _kind):
        said, self.log = self.log, []
        return said

    def get(self, address):
        self.page
        self.site.opened(self.windows[self.handle], address)

    def quit(self):
        self.closed = True


# Microsoft, Graph Explorer and DUO.

BUTTONS = '<input type="button" id="idBtn_Back" value="%s"><input type="submit" id="idSIButton9" value="%s">'
PERMISSION = '''<meta name="PageID" content="ConvergedConsent"><form action="https://login.microsoftonline.com/common/Consent/Set"><div>dana@example.com</div>
  <div role="heading">Permissions requested</div><a id="appDomainLinkToAppInfo">developer.microsoft.com</a><div role="button">Read your mail automatically</div>''' + BUTTONS % ("Cancel", "Accept") + "</form>"
ADMIN = '''<meta name="PageID" content="ConvergedError"><div>Need admin approval</div><div>Graph Explorer needs permission to access resources in your organization
  that only an admin can grant.</div><a>Return to the application without granting consent</a>'''
PAGES = {
    "user": '<meta name="PageID" content="ConvergedSignIn"><form action="/common/login"><div>Sign in</div><input type="email" name="loginfmt"><input type="submit" id="idSIButton9" value="Next"></form>',
    "tile": '''<meta name="PageID" content="ConvergedSignIn"><div>Pick an account</div><div id="tilesHolder">%s<div role="listitem"><div role="button" id="otherTile"><div>Use another account</div></div></div></div>''',
    "password": '''<meta name="PageID" content="ConvergedSignIn"><form action="/common/login"><input type="hidden" name="loginfmt" value="dana@example.com"><div>dana@example.com</div><div>Enter password</div>
      <input type="password" name="passwd"><input type="submit" id="idSIButton9" value="Sign in"></form>''',
    "wrong": '<div>Enter password</div><div>Your account or password is incorrect.</div><input type="password" name="passwd"><input type="submit" id="idSIButton9" value="Sign in">',
    "stay": '''<meta name="PageID" content="KmsiInterrupt"><form action="/kmsi"><div id="kmsiTitle">Stay signed in?</div><div id="KmsiDescription">Do this to reduce the number of times you are asked to sign in.</div>''' + BUTTONS % ("No", "Yes") + "</form>",
    "permission": PERMISSION, "admin": ADMIN,
    "duo": "<div>Check for a prompt</div><button>Send Me a Push</button><button>Call Me</button><button>Enter a Passcode</button>",
    # An older DUO stands in a frame of the page that asked for it.
    "frame": '<div>Approve the sign-in</div><iframe src="https://api-demo.duosecurity.com/frame/web/v1/auth"></iframe>',
    "nothing": "<div>One moment</div>",
}
TILE = '<div role="listitem"><div role="button" data-test-id="%s"><div>Dana Levi</div><div>%s</div><div>Signed in</div></div></div>'


class Microsoft:
    """`way`: the pages of one sign-in, in their order. After the last of them its window goes back to Graph Explorer, and closes when `closes`.
    `asked`: the pages of the address that asks for a permission, in a window that the person sees. `person`: what the person does there with the
    question for the permission, and how many seconds they take for it and for DUO.
    `covered`, `deaf`: so many seconds after it came a page cannot be clicked, or does not notice a press. `again`: what a second press on a page does while
    the next one is on its way: nothing ("ignored"), or it begins from the start ("restarts"), or both count ("counts")."""

    def __init__(self, *way, closes=True, asked=("permission",), person=None, tiles=(DANA,), scopes=("Calendars.Read", "User.Read"), name=DANA, pages=None, reads=True, delay=1.0,
                 covered=0.0, deaf=0.0, again="ignored"):
        self.clock, self.way, self.closes, self.asked, self.person = Clock(), way or ("tile",), closes, asked, person
        self.tiles, self.scopes, self.name, self.reads, self.delay = tiles, tuple(scopes), name, reads, delay
        self.covered, self.deaf, self.again = covered, deaf, again
        self.pages, self.browsers, self.pressed, self.typed, self.ages, self.opens, self.commands, self.token = {**PAGES, **(pages or {})}, [], [], [], [], [], [], None

    # Selenium starts one browser. The program may start another one after it. Graph Explorer keeps its token in the folder of the browser
    # (cacheLocation in its msal-app.ts), and Microsoft's library leaves it there for whoever answered "Stay signed in?" with Yes.
    def build(self, _browser, headless):
        folder = os.environ.get("MEETINGS_CHROME_PROFILE", "")
        if folder and not os.path.isdir(folder):
            self.token = None
            os.mkdir(folder)
        self.browsers.append(Browser(self, headless))
        return self.browsers[-1]

    def opened(self, window, address):
        self.opens.append(address)
        window.turn += 1
        self.clock.sleep(1.5)  # The page loads. The program waits for that in every version.
        if urlparse(address).hostname == "developer.microsoft.com":
            window.show("explorer", address, "<div>Starting the Microsoft Graph Explorer...</div>", "Graph Explorer")
            self.clock.later(1.5, lambda: self.explorer(window))
        elif asked_for(address)["response_type"] == "code":
            self.go(window, list(self.asked), "asked")
        else:
            self.go(window, list(self.way), "direct")

    def explorer(self, window):
        if self.token and json.loads(base64.urlsafe_b64decode(self.token.split(".")[1] + "=="))["exp"] <= self.clock.now:
            self.token = None
        # The button has no text of its own, only a label.
        who = '<button aria-label="Dana Levi"></button>' if self.token else '<button aria-label="Sign in"></button>'
        window.show("explorer", window.page.address, f'<div id="root">{who}<button>Run query</button></div>', "Graph Explorer")
        if self.token and self.reads:
            self.requested(window.browser)  # Graph Explorer asks who the person is.

    def go(self, window, left, kind, wait=0.0):
        """The next page of this window, or the way back to Graph Explorer."""
        if self.again != "counts":
            window.turn += 1
        turn = window.turn

        def show():
            if window not in window.browser.windows.values() or window.turn != turn:
                return
            window.left, window.kind = left[1:], kind
            if not left:
                return self.back(window, kind)
            name = left[0]
            html = self.pages[name]
            if name == "tile":
                html = html % "".join(TILE % (one, one) for one in self.tiles)
            address = "https://api-demo.duosecurity.com/frame/v4/auth/prompt" if name == "duo" else MICROSOFT
            window.show(name, address, html, "" if name == "duo" else "Sign in to your account")
            if name in ("permission", "admin", "duo") and kind == "asked" and self.person:
                what, seconds = self.person
                self.clock.later(seconds, lambda: self.answered(window, "accept" if name == "duo" and what == "decline" else what, name))
        self.clock.later(wait, show) if wait else show()

    def answered(self, window, what, name):
        """The person, not the program."""
        if what == "close":
            window.browser.windows = {handle: one for handle, one in window.browser.windows.items() if one is not window}
        elif what == "quit":
            window.browser.gone = True
        elif what == "accept":
            if name == "permission":
                # Microsoft remembers it, and does not ask for it again.
                self.scopes, self.asked = (*self.scopes, "Mail.Read"), [page for page in self.asked if page != name]
            self.go(window, window.left, window.kind, self.delay)
        elif what == "decline":
            window.show("explorer", EXPLORER + "#error=access_denied&error_description=AADSTS65004%3a+User+declined+to+consent+to+access+the+app.", "", "Graph Explorer")

    def back(self, window, kind):
        window.show("explorer", EXPLORER + ("#" if kind == "direct" else "#code=0.invented"), "<div>One moment</div>", "Graph Explorer")
        if kind == "asked":
            return
        if kind == "direct":
            # Graph Explorer did not start this sign-in, so it knows nothing of it.
            return self.clock.later(1.5, lambda: self.explorer(window))
        browser, main = window.browser, window.browser.windows["main"]
        if self.closes:
            self.clock.later(0.2, lambda: browser.windows.pop("popup", None))
        self.clock.later(0.8, lambda: self.signed_in(browser, main))

    def signed_in(self, browser, main):
        self.token = graph_token(self.name, self.scopes, int(self.clock.now) + 3600)
        self.explorer(main)

    def requested(self, browser):
        headers = {"Authorization": "Bearer " + (self.token or "{token:https://graph.microsoft.com/}")}
        browser.log.append({"message": json.dumps({"message": {"method": "Network.requestWillBeSentExtraInfo", "params": {"headers": headers}}})})

    def pressed_on(self, page, node, by_key=False):
        window, name, age = page.window.around.window if page.window.around else page.window, page.name, self.clock.now - page.since
        if age < self.covered and not by_key:
            raise ElementClickInterceptedException()
        self.pressed.append((name, node.attrs.get("id") or node.attrs.get("name") or node.attrs.get("aria-label") or node.text))
        self.ages.append((name, age))
        if name in ("permission", "admin"):
            raise AssertionError("The program pressed something on the page that only the person may answer.")
        if age < self.deaf:
            return
        if name == "explorer":
            if node.attrs.get("aria-label") == "Sign in":
                popup = window.browser.windows["popup"] = Window(window.browser)
                popup.show("blank", "about:blank", "")
                self.go(popup, list(self.way), "popup", self.delay)
            elif node.text == "Run query":
                self.requested(window.browser)
        elif name == "duo" and "Push" in node.text:
            window.show("sent", page.address, "<div>Pushed a login request to your device.</div>")
            self.go(window, window.left, window.kind, 6.0)
        elif name in ("tile", "user", "password", "stay") and node.attrs.get("id") not in ("idBtn_Back", "otherTile"):
            if name in ("user", "password") and not any(field.attrs.get("value") for field in page.nodes if field.attrs.get("name") in ("loginfmt", "passwd") and field.shown()):
                return  # "Enter your password." The page stays.
            if not (page.left and self.again == "ignored"):
                page.left = True
                self.go(window, window.left, window.kind, self.delay)


def asked_for(address):
    """What an address of Microsoft asks for."""
    return {name: values[0] for name, values in parse_qs(urlparse(address).query).items()}
