from __future__ import annotations

import _thread
import argparse
import base64
import json
import os
import signal
import sys
import queue
import threading
import time
from datetime import datetime, timedelta, timezone
from urllib.parse import parse_qs, urlencode, urlparse

import csv
import shutil
import pytz
import requests
from urllib3.exceptions import ProtocolError
from selenium import webdriver
from selenium.common.exceptions import (
    NoSuchElementException,
    NoSuchWindowException,
    StaleElementReferenceException,
    TimeoutException,
    WebDriverException,
)
from selenium.webdriver.common.by import By
from selenium.webdriver.common.keys import Keys
from selenium.webdriver.chrome.service import Service as ChromeService
from selenium.webdriver.support import expected_conditions as EC
from selenium.webdriver.support.ui import WebDriverWait
import subprocess


GRAPH_EXPLORER_URL = "https://developer.microsoft.com/en-us/graph/graph-explorer"
GRAPH_EXPLORER_CLIENT_ID = "de8bc8b5-d9f9-48b1-a8ad-b748da725064"
GRAPH_EXPLORER_SCOPES = (
    "https://graph.microsoft.com/Calendars.Read "
    "https://graph.microsoft.com/User.Read "
    "openid profile"
)
DUO_ACTION_REQUIRED_SIGNAL = "__HRS_DUO_ACTION_REQUIRED__"
# Finding the phone and unlocking it takes a while. DUO itself gives up after about a minute.
DUO_MICROSOFT_REDIRECT_TIMEOUT_SECONDS = 75
DUO_CHOICE_TIMEOUT_SECONDS = 120
OAUTH_CAPTURE_PREFIX = "__HRS_GRAPH_OAUTH_FRAGMENT__"
WINDOWS_TZ_MAP = {
    "Israel Standard Time": "Asia/Jerusalem",
    "UTC": "UTC",
    "GMT Standard Time": "Europe/London",
    "E. Europe Standard Time": "Europe/Bucharest",
    "Eastern Standard Time": "America/New_York",
    "Central Europe Standard Time": "Europe/Budapest",
    "W. Europe Standard Time": "Europe/Berlin",
    "Pacific Standard Time": "America/Los_Angeles",
}


try:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")
except Exception:
    pass


def log(message: str) -> None:
    print(message, file=sys.stderr, flush=True)


stopping = threading.Event()
app_replies: queue.Queue[str] | None = None


def stop(*_signal) -> None:
    # A normal exit, so that the browser is closed as well. Only the first request counts: a second one would
    # interrupt the closing.
    if not stopping.is_set():
        stopping.set()
        raise SystemExit(1)


def read_app_input(replies: queue.Queue[str], until_closed: bool) -> None:
    # select() cannot wait on Windows pipes. Read the pipe in a daemon with
    # an independent raw stream so a timeout never holds stdin's shutdown lock.
    def read() -> None:
        try:
            if sys.stdin is sys.__stdin__:
                with os.fdopen(os.dup(sys.stdin.fileno()), "rb", buffering=0) as pipe:
                    line = pipe.readline(256)
                    while line and until_closed:
                        replies.put(line.decode("utf-8"))
                        line = pipe.readline(256)
                    reply = line.decode("utf-8")
            else:
                reply = sys.stdin.readline(256)
        except (OSError, UnicodeError, ValueError):
            reply = ""
        if until_closed:
            _thread.interrupt_main()
        replies.put(reply)

    threading.Thread(target=read, daemon=True).start()


def stop_with_the_app() -> None:
    global app_replies
    signal.signal(signal.SIGTERM, stop)
    if os.getenv("MEETINGS_STOP_WITH_APP") == "1":
        # Windows has no signal that a program can answer. There the end of the input asks for the exit.
        signal.signal(signal.SIGINT, stop)
        app_replies = queue.Queue()
        read_app_input(app_replies, until_closed=True)


def request_duo_action() -> tuple[str, str | None]:
    log(DUO_ACTION_REQUIRED_SIGNAL)
    replies = app_replies
    if replies is None:
        replies = queue.Queue(maxsize=1)
        read_app_input(replies, until_closed=False)
    try:
        raw = replies.get(timeout=DUO_CHOICE_TIMEOUT_SECONDS).strip()
    except queue.Empty:
        raise RuntimeError("DUO verification timed out. Start a new sync.") from None
    if not raw:
        raise RuntimeError("DUO verification choice was not received from HRS Desktop.")
    passcode = None
    try:
        payload = json.loads(raw)
    except json.JSONDecodeError:
        payload = raw
    if isinstance(payload, dict):
        selected = str(payload.get("action") or "").strip().lower()
        passcode_value = str(payload.get("passcode") or "").strip()
        passcode = passcode_value or None
    else:
        selected = str(payload).strip().lower()
    if selected not in {"push", "call", "passcode"}:
        if not selected:
            raise RuntimeError("DUO verification choice was not received from HRS Desktop.")
        raise RuntimeError("Unsupported DUO verification choice.")
    if selected == "passcode":
        if not passcode or not passcode.isdigit() or not 4 <= len(passcode) <= 10:
            raise RuntimeError("Enter a valid numeric DUO passcode.")
    return selected, passcode


def find_duo_action_button_in_current_context(driver, action: str, depth: int = 0):
    expected_terms = (
        ("send me a push", "send a push", "duo push", "push")
        if action == "push"
        else (
            ("call me", "phone call", "make a call", "call")
            if action == "call"
            else ("enter a passcode", "use a passcode", "passcode")
        )
    )
    for element in driver.find_elements(
        By.CSS_SELECTOR,
        "button, input[type='button'], input[type='submit'], [role='button']",
    ):
        try:
            if not element.is_displayed() or not element.is_enabled():
                continue
            label = " ".join(
                filter(
                    None,
                    [
                        element.text,
                        element.get_attribute("value"),
                        element.get_attribute("aria-label"),
                        element.get_attribute("title"),
                    ],
                )
            ).strip().lower()
            if any(term in label for term in expected_terms):
                return element
        except (StaleElementReferenceException, WebDriverException):
            continue
    if action == "push":
        try:
            fallback = driver.find_element(By.CSS_SELECTOR, "button.auth-button.positive")
            if fallback.is_displayed() and fallback.is_enabled():
                return fallback
        except (NoSuchElementException, StaleElementReferenceException, WebDriverException):
            pass

    if depth >= 4:
        return None

    try:
        frames = driver.find_elements(By.CSS_SELECTOR, "iframe, frame")
    except WebDriverException:
        frames = []
    for frame_index in range(len(frames)):
        switched = False
        try:
            current_frames = driver.find_elements(By.CSS_SELECTOR, "iframe, frame")
            if frame_index >= len(current_frames):
                break
            driver.switch_to.frame(current_frames[frame_index])
            switched = True
            button = find_duo_action_button_in_current_context(driver, action, depth + 1)
            if button:
                return button
        except (NoSuchElementException, StaleElementReferenceException, WebDriverException):
            pass
        if switched:
            try:
                driver.switch_to.parent_frame()
            except WebDriverException:
                try:
                    driver.switch_to.default_content()
                except WebDriverException:
                    return None
    return None


def find_duo_action_button(driver, action: str):
    try:
        driver.switch_to.default_content()
    except WebDriverException:
        return None
    return find_duo_action_button_in_current_context(driver, action)


def submit_duo_passcode(driver, passcode: str) -> None:
    passcode_button = find_duo_action_button(driver, "passcode")
    if not passcode_button:
        raise RuntimeError("The DUO passcode option is not available on the sign-in page.")
    passcode_button.click()

    passcode_input = WebDriverWait(driver, 5).until(
        lambda current_driver: next(
            (
                field
                for field in current_driver.find_elements(
                    By.CSS_SELECTOR,
                    "input[name='passcode'], input[aria-label*='passcode' i]",
                )
                if field.is_displayed() and field.is_enabled()
            ),
            None,
        )
    )
    passcode_input.clear()
    passcode_input.send_keys(passcode)

    login_button = WebDriverWait(driver, 5).until(
        lambda current_driver: next(
            (
                button
                for button in current_driver.find_elements(
                    By.CSS_SELECTOR, "button, input[type='submit']"
                )
                if button.is_displayed()
                and button.is_enabled()
                and "log in"
                in " ".join(
                    filter(
                        None,
                        [
                            button.text,
                            button.get_attribute("value"),
                            button.get_attribute("aria-label"),
                        ],
                    )
                ).lower()
            ),
            None,
        )
    )
    login_button.click()


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "--browser",
        choices=["safari", "chrome"],
        default="safari",
        help="Browser to use for Selenium.",
    )
    parser.add_argument(
        "--month",
        default=None,
        help="Month in YYYY-MM format (defaults to current UTC month).",
    )
    parser.add_argument(
        "--tz",
        default="Asia/Jerusalem",
        help="Timezone for output formatting.",
    )
    parser.add_argument(
        "--csv",
        default=None,
        help="Optional path to write CSV output.",
    )
    parser.add_argument(
        "--headless",
        action="store_true",
        help="Run Chrome in headless mode (ignored for Safari).",
    )
    parser.add_argument(
        "--attendance",
        action="store_true",
        help="Include attendance lookup (requires extra permissions).",
    )
    args = parser.parse_args()
    if args.browser == "safari" and sys.platform != "darwin":
        args.browser = "chrome"
    return args


def month_range(month_value: str | None, timezone_name: str) -> tuple[str, str, str]:
    try:
        local_tz = pytz.timezone(timezone_name)
    except Exception:
        local_tz = pytz.timezone("Asia/Jerusalem")
    now = datetime.now(local_tz)
    if month_value:
        try:
            year, month = month_value.split("-")
            start = local_tz.localize(datetime(int(year), int(month), 1))
        except ValueError:
            raise ValueError("Invalid --month format. Use YYYY-MM.")
    else:
        start = local_tz.localize(datetime(now.year, now.month, 1))
    if start.month == 12:
        next_month = local_tz.localize(datetime(start.year + 1, 1, 1))
    else:
        next_month = local_tz.localize(datetime(start.year, start.month + 1, 1))
    end = next_month - timedelta(seconds=1)
    start_iso = start.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    end_iso = end.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    return start_iso, end_iso, start.strftime("%Y-%m")


def dismiss_safari_cookie_prompt(delay: float = 5.0):
    time.sleep(delay)
    applescript = r'''
    tell application "System Events"
      tell process "Safari"
        if exists window 1 then
          try
            click button "Allow" of window 1
          end try
        end if
      end tell
    end tell
    '''
    subprocess.run(["osascript", "-e", applescript], check=False)


def version_tuple(value: str) -> tuple[int, ...]:
    parts = []
    for part in value.split("."):
        if not part.isdigit():
            break
        parts.append(int(part))
    return tuple(parts)


def executable_file(path: str | None) -> str | None:
    if path and os.path.isfile(path) and (os.name == "nt" or os.access(path, os.X_OK)):
        return path
    return None


def selenium_cache_kind_root(kind: str) -> str:
    return os.path.expanduser(os.path.join("~", ".cache", "selenium", kind))


def selenium_cache_entries(kind: str) -> list[tuple[tuple[int, ...], str, str]]:
    root = selenium_cache_kind_root(kind)
    if not os.path.isdir(root):
        return []
    entries: list[tuple[tuple[int, ...], str, str]] = []
    for arch in os.listdir(root):
        arch_root = os.path.join(root, arch)
        if not os.path.isdir(arch_root):
            continue
        for version in os.listdir(arch_root):
            version_root = os.path.join(arch_root, version)
            if os.path.isdir(version_root):
                entries.append((version_tuple(version), version, version_root))
    return sorted(entries, reverse=True)


def find_cached_executable(root: str, names: set[str]) -> str | None:
    for current_root, _dirs, files in os.walk(root):
        for filename in files:
            if filename in names:
                found = executable_file(os.path.join(current_root, filename))
                if found:
                    return found
    return None


def discover_chrome_binary() -> str | None:
    env_path = executable_file(
        os.getenv("MEETINGS_CHROME_BINARY", "").strip()
        or os.getenv("AGENDA_CHROME_BINARY", "").strip()
        or os.getenv("CHROME_BINARY", "").strip()
    )
    if env_path:
        return env_path
    if os.name == "nt":
        candidates = [
            os.path.join(os.getenv("PROGRAMFILES", ""), "Google", "Chrome", "Application", "chrome.exe"),
            os.path.join(os.getenv("PROGRAMFILES(X86)", ""), "Google", "Chrome", "Application", "chrome.exe"),
            os.path.join(os.getenv("LOCALAPPDATA", ""), "Google", "Chrome", "Application", "chrome.exe"),
            os.path.join(os.getenv("PROGRAMFILES", ""), "Chromium", "Application", "chrome.exe"),
        ]
    else:
        candidates = [
            "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
            os.path.expanduser("~/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"),
            "/Applications/Chromium.app/Contents/MacOS/Chromium",
            shutil.which("google-chrome") or "",
            shutil.which("chromium") or "",
            shutil.which("chromium-browser") or "",
        ]
    for candidate in candidates:
        found = executable_file(candidate)
        if found:
            return found
    cached = cached_chrome_binaries()
    return cached[0][2] if cached else None


def cached_chrome_binaries() -> list[tuple[tuple[int, ...], str, str]]:
    cached: list[tuple[tuple[int, ...], str, str]] = []
    executable_names = {"chrome.exe"} if os.name == "nt" else {"Google Chrome for Testing", "chrome"}
    for version_data, version, root in selenium_cache_entries("chrome"):
        candidate = find_cached_executable(root, executable_names)
        if candidate:
            cached.append((version_data, version, candidate))
    return sorted(cached, reverse=True)


def cached_chromedrivers() -> list[tuple[tuple[int, ...], str, str]]:
    cached: list[tuple[tuple[int, ...], str, str]] = []
    executable_names = {"chromedriver.exe"} if os.name == "nt" else {"chromedriver"}
    for version_data, version, root in selenium_cache_entries("chromedriver"):
        candidate = find_cached_executable(root, executable_names)
        if candidate:
            cached.append((version_data, version, candidate))
    return sorted(cached, reverse=True)


def cached_chrome_driver_pair() -> tuple[str, str] | None:
    drivers_by_major = {
        version.split(".", 1)[0]: (version, path)
        for _version_tuple, version, path in cached_chromedrivers()
        if version
    }
    for _version_tuple, chrome_version, chrome_path in cached_chrome_binaries():
        major = chrome_version.split(".", 1)[0]
        driver = drivers_by_major.get(major)
        if driver:
            driver_version, driver_path = driver
            log(
                "Using cached Chrome for Testing pair "
                f"chrome={chrome_version} chromedriver={driver_version}"
            )
            return chrome_path, driver_path
    return None


def chrome_binary_version(binary_path: str | None) -> str | None:
    if not binary_path:
        return None
    normalized_binary_path = os.path.normcase(os.path.normpath(binary_path))
    is_installed_windows_chrome = (
        os.name == "nt"
        and normalized_binary_path.endswith(
            os.path.normcase(r"Google\Chrome\Application\chrome.exe")
        )
    )
    if is_installed_windows_chrome:
        # Starting chrome.exe with only --version can open the user's regular Chrome
        # window on Windows. Read the installed version from the registry first so a
        # background meeting sync never creates a visible browser.
        try:
            import winreg

            registry_locations = (
                (winreg.HKEY_CURRENT_USER, r"Software\Google\Chrome\BLBeacon"),
                (winreg.HKEY_LOCAL_MACHINE, r"Software\Google\Chrome\BLBeacon"),
                (winreg.HKEY_LOCAL_MACHINE, r"Software\WOW6432Node\Google\Chrome\BLBeacon"),
            )
            for hive, key_path in registry_locations:
                try:
                    with winreg.OpenKey(hive, key_path) as key:
                        value, _value_type = winreg.QueryValueEx(key, "version")
                    if isinstance(value, str) and value[:1].isdigit():
                        return value.strip()
                except OSError:
                    continue
        except (ImportError, OSError):
            pass
    try:
        command = [binary_path, "--version"]
        kwargs = {}
        if os.name == "nt":
            command = [binary_path, "--headless=new", "--disable-gpu", "--version"]
            kwargs["creationflags"] = getattr(subprocess, "CREATE_NO_WINDOW", 0)
        output = subprocess.check_output(command, text=True, timeout=5, **kwargs)
    except Exception:
        return None
    match = output.strip().split()
    for part in match:
        if part and part[0].isdigit():
            return part
    return None


def discover_chromedriver(chrome_version: str | None) -> str | None:
    env_path = executable_file(
        os.getenv("MEETINGS_CHROMEDRIVER", "").strip()
        or os.getenv("AGENDA_CHROMEDRIVER", "").strip()
        or os.getenv("CHROMEDRIVER", "").strip()
    )
    if env_path:
        return env_path
    found = executable_file(shutil.which("chromedriver"))
    if found:
        return found
    chrome_major = chrome_version.split(".", 1)[0] if chrome_version else None
    cached = [
        (version_data, version, candidate)
        for version_data, version, candidate in cached_chromedrivers()
        if chrome_major and version.startswith(f"{chrome_major}.")
    ]
    if cached:
        return cached[0][2]
    if chrome_major:
        log(f"No cached ChromeDriver matched Chrome major version {chrome_major}.")
    return None


def build_driver(browser: str, headless: bool):
    if browser == "chrome":
        options = webdriver.ChromeOptions()
        chrome_binary = discover_chrome_binary()
        chrome_version = chrome_binary_version(chrome_binary)
        chromedriver = discover_chromedriver(chrome_version)
        if chrome_binary and chrome_version and not chromedriver:
            pair = cached_chrome_driver_pair()
            if pair:
                chrome_binary, chromedriver = pair
                chrome_version = chrome_binary_version(chrome_binary)
        if chrome_binary:
            options.binary_location = chrome_binary
            log(f"Using Chrome binary: {chrome_binary}")
        if chromedriver:
            log(f"Using ChromeDriver: {chromedriver}")
        profile_dir = (
            os.getenv("MEETINGS_CHROME_PROFILE", "").strip()
            or os.getenv("AGENDA_CHROME_PROFILE", "").strip()
        )
        if profile_dir:
            options.add_argument(f"--user-data-dir={profile_dir}")
            options.add_argument("--profile-directory=Default")
        options.add_argument("--disable-logging")
        options.add_argument("--log-level=3")
        options.add_argument("--silent")
        options.add_experimental_option("excludeSwitches", ["enable-logging", "enable-automation"])
        options.add_experimental_option("useAutomationExtension", False)
        options.set_capability("goog:loggingPrefs", {"performance": "ALL"})
        options.add_experimental_option(
            "perfLoggingPrefs",
            {"enableNetwork": True, "enablePage": False},
        )
        if not (os.name == "nt" and headless):
            options.add_argument("--start-maximized")
        if headless:
            log("Background mode enabled. Running Chrome headless.")
            options.add_argument("--headless=new")
            options.add_argument("--window-size=1280,900")
            options.add_argument("--disable-gpu")
            options.add_argument("--no-first-run")
            options.add_argument("--no-default-browser-check")
            options.add_argument("--disable-blink-features=AutomationControlled")
            options.add_argument("--disable-backgrounding-occluded-windows")
            options.add_argument("--disable-renderer-backgrounding")
            if os.name == "nt":
                options.add_argument("--disable-features=MediaRouter,OptimizationHints,Translate")
                options.add_argument("--remote-debugging-pipe")
        if chromedriver:
            service_kwargs = {}
            if os.name == "nt":
                service_kwargs["popen_kw"] = {
                    "creation_flags": getattr(subprocess, "CREATE_NO_WINDOW", 0)
                }
            service = ChromeService(
                executable_path=chromedriver,
                log_output=subprocess.DEVNULL,
                **service_kwargs,
            )
        else:
            service = ChromeService()
        try:
            driver = webdriver.Chrome(service=service, options=options)
        except SystemExit:
            # Stopped while Chrome was starting: there is no driver yet that could be closed.
            service.stop()
            raise
        try:
            driver.execute_cdp_cmd("Network.enable", {})
        except Exception:
            pass
        install_oauth_fragment_capture(driver)
        return driver
    return webdriver.Safari()


def fetch_events(url: str, headers: dict, *, get=None, sleep=time.sleep) -> list[dict]:
    get = get or requests.get
    events = []
    seen = set()
    while url:
        parsed = urlparse(url)
        if parsed.scheme != "https" or parsed.netloc.lower() not in ("graph.microsoft.com", "graph.microsoft.com:443") or parsed.fragment:
            raise RuntimeError("Invalid Microsoft Graph calendar continuation.")
        if url in seen or len(seen) >= 200:
            raise RuntimeError("Microsoft Graph calendar pagination did not finish.")
        seen.add(url)
        for attempt in range(3):
            response = get(url, headers=headers, timeout=60, allow_redirects=False)
            if response.status_code == 200:
                break
            retry = response.headers.get("Retry-After", str(1 << attempt))
            if response.status_code in (429, 503) and attempt < 2 and retry.isdigit() and len(retry) < 3 and int(retry) <= 10:
                sleep(int(retry))
                continue
            raise RuntimeError(f"Graph calendar request failed ({response.status_code}); no partial month was imported.")
        page = response.json()
        if not isinstance(page, dict) or not isinstance(page.get("value"), list):
            raise RuntimeError("Microsoft Graph returned an invalid calendar page; no partial month was imported.")
        events.extend(page["value"])
        if len(events) > 5000:
            raise RuntimeError("Calendar month exceeds the supported 5000 events.")
        url = page.get("@odata.nextLink")
        if url is not None and (not isinstance(url, str) or not url):
            raise RuntimeError("Invalid Microsoft Graph calendar continuation.")
    return events


def escape_odata_string(value: str) -> str:
    return value.replace("'", "''")


def normalize_iso_datetime(value: str) -> str:
    if value.endswith("Z"):
        value = value[:-1] + "+00:00"
    if "." not in value:
        return value
    base, rest = value.split(".", 1)
    offset = ""
    frac = rest
    if "+" in rest:
        frac, offset = rest.split("+", 1)
        offset = f"+{offset}"
    elif "-" in rest:
        frac, offset = rest.split("-", 1)
        offset = f"-{offset}"
    frac = (frac + "000000")[:6]
    return f"{base}.{frac}{offset}"


def resolve_timezone(label: str | None, default_tz: pytz.BaseTzInfo) -> pytz.BaseTzInfo:
    if label:
        if "/" in label:
            try:
                return pytz.timezone(label)
            except Exception:
                pass
        mapped = WINDOWS_TZ_MAP.get(label)
        if mapped:
            try:
                return pytz.timezone(mapped)
            except Exception:
                pass
    return default_tz


def parse_event_time(part: dict | None, output_tz: pytz.BaseTzInfo) -> datetime | None:
    if not part or not isinstance(part, dict):
        return None
    raw = part.get("dateTime")
    if not raw or not isinstance(raw, str):
        return None
    value = normalize_iso_datetime(raw)
    try:
        parsed = datetime.fromisoformat(value)
    except Exception:
        return None
    if parsed.tzinfo is None:
        source_tz = resolve_timezone(part.get("timeZone"), output_tz)
        parsed = source_tz.localize(parsed)
    return parsed.astimezone(output_tz)


def event_subject_for_log(event: object, index: int) -> str:
    if not isinstance(event, dict):
        return f"event_{index + 1}"
    subject = event.get("subject")
    if isinstance(subject, str) and subject.strip():
        return subject.strip()[:120]
    return f"event_{index + 1}"


def fetch_attendance(join_url: str | None, headers: dict) -> tuple[int, list[str]] | None:
    if not join_url:
        return None
    try:
        response = requests.get(
            "https://graph.microsoft.com/v1.0/me/onlineMeetings",
            headers=headers,
            params={"$filter": f"joinWebUrl eq '{escape_odata_string(join_url)}'"},
        )
        if response.status_code != 200:
            log(f"Attendance lookup failed: {response.status_code} {response.text}")
            return None
        meetings = response.json().get("value", [])
        if not meetings:
            return None
        meeting_id = meetings[0].get("id")
        if not meeting_id:
            return None
        reports_response = requests.get(
            f"https://graph.microsoft.com/v1.0/me/onlineMeetings/{meeting_id}/attendanceReports",
            headers=headers,
        )
        if reports_response.status_code != 200:
            log(f"Attendance reports failed: {reports_response.status_code} {reports_response.text}")
            return None
        reports = reports_response.json().get("value", [])
        if not reports:
            return None
        reports.sort(key=lambda report: report.get("createdDateTime", ""))
        report_id = reports[-1].get("id")
        if not report_id:
            return None
        records_response = requests.get(
            f"https://graph.microsoft.com/v1.0/me/onlineMeetings/{meeting_id}/attendanceReports/{report_id}/attendanceRecords",
            headers=headers,
        )
        if records_response.status_code != 200:
            log(f"Attendance records failed: {records_response.status_code} {records_response.text}")
            return None
        records = records_response.json().get("value", [])
        emails = set()
        for record in records:
            identity = record.get("identity") or {}
            user = identity.get("user") or {}
            email = user.get("email")
            if email:
                emails.add(email)
        return len(records), sorted(emails)
    except Exception as exc:
        log(f"Attendance lookup error: {exc}")
    return None


def normalize_token_value(value: str | None) -> str:
    if not isinstance(value, str):
        return ""
    clean = value.strip().strip('"').strip("'")
    if clean.lower().startswith("bearer "):
        clean = clean.split(None, 1)[1].strip()
    return clean


def looks_like_jwt(value: str) -> bool:
    value = normalize_token_value(value)
    parts = value.split(".")
    if len(parts) != 3:
        return False
    if not all(len(part) > 10 for part in parts):
        return False
    try:
        padded = parts[0] + "=" * (-len(parts[0]) % 4)
        header = json.loads(base64.urlsafe_b64decode(padded.encode("ascii")).decode("utf-8"))
        return isinstance(header, dict) and bool(header.get("alg"))
    except Exception:
        return False


def decode_jwt_payload(value: str) -> dict:
    value = normalize_token_value(value)
    parts = value.split(".")
    if len(parts) != 3:
        return {}
    try:
        padded = parts[1] + "=" * (-len(parts[1]) % 4)
        payload = json.loads(base64.urlsafe_b64decode(padded.encode("ascii")).decode("utf-8"))
        return payload if isinstance(payload, dict) else {}
    except Exception:
        return {}


def token_rejection_reason(value: str | None) -> str:
    token = normalize_token_value(value)
    if not token:
        return "empty"
    parts = token.split(".")
    if len(parts) != 3:
        return "not_jwt"
    if not all(len(part) > 10 for part in parts):
        return "short_jwt_parts"
    if not looks_like_jwt(token):
        return "bad_jwt_header"
    payload = decode_jwt_payload(token)
    if not payload:
        return "bad_jwt_payload"
    exp = payload.get("exp")
    if isinstance(exp, (int, float)) and exp < time.time() + 60:
        return "expired"
    audience = str(payload.get("aud") or "").lower()
    scopes = str(payload.get("scp") or "").lower()
    roles = payload.get("roles")
    is_graph_audience = (
        "graph.microsoft.com" in audience
        or audience == "00000003-0000-0000-c000-000000000000"
    )
    has_graph_scope = any(scope in scopes for scope in ["calendars.read", "calendars.readbasic", "user.read"])
    if is_graph_audience and (has_graph_scope or isinstance(roles, list)):
        return "accepted"
    if is_graph_audience:
        return "accepted"
    return "not_graph_access_token"


def looks_like_graph_access_token(value: str) -> bool:
    token = normalize_token_value(value)
    reason = token_rejection_reason(token)
    if reason == "accepted":
        return True
    # Microsoft explicitly treats access tokens as opaque. Some tenants issue a
    # non-JWT Graph token, so the client must not reject it only because it cannot
    # decode it. Short values (including Graph Explorer's abbreviated display
    # token) remain rejected; the Graph calendar request is the final authority.
    return (
        token.count(".") != 2
        and len(token) >= 160
        and not any(character.isspace() for character in token)
    )


def build_direct_graph_authorize_url() -> str:
    params = {
        "client_id": GRAPH_EXPLORER_CLIENT_ID,
        "response_type": "token",
        "redirect_uri": GRAPH_EXPLORER_URL,
        "response_mode": "fragment",
        "scope": GRAPH_EXPLORER_SCOPES,
        "prompt": "select_account",
    }
    return f"https://login.microsoftonline.com/common/oauth2/v2.0/authorize?{urlencode(params)}"


def extract_access_token_from_url(url: str | None) -> str | None:
    if not url:
        return None
    parsed = urlparse(url)
    for part in (parsed.fragment, parsed.query):
        if not part:
            continue
        values = parse_qs(part)
        for key in ("access_token", "token"):
            token = normalize_token_value((values.get(key) or [None])[0])
            if looks_like_graph_access_token(token):
                return token
    return None


def install_oauth_fragment_capture(driver) -> None:
    """Preserve the OAuth fragment before the Graph Explorer SPA removes it."""
    source = f"""
      (() => {{
        const prefix = {json.dumps(OAUTH_CAPTURE_PREFIX)};
        const capture = () => {{
          try {{
            const fragment = window.location.hash || '';
            if (fragment.includes('access_token=')) {{
              window.name = prefix + fragment;
              window.sessionStorage.setItem(prefix, fragment);
            }}
          }} catch (_error) {{}}
        }};
        capture();
        window.addEventListener('hashchange', capture, true);
      }})();
    """
    try:
        driver.execute_cdp_cmd(
            "Page.addScriptToEvaluateOnNewDocument",
            {"source": source},
        )
    except Exception:
        # Safari has no Chrome DevTools API. The regular URL/storage checks remain active.
        pass


def extract_access_token_from_oauth_capture(driver) -> str | None:
    try:
        current_url = driver.current_url
    except Exception:
        current_url = None
    token = extract_access_token_from_url(current_url)
    if token:
        return token

    try:
        values = driver.execute_script(
            """
            const prefix = arguments[0];
            const values = [window.name || ''];
            try { values.push(window.sessionStorage.getItem(prefix) || ''); } catch (_error) {}
            try { values.push(window.localStorage.getItem(prefix) || ''); } catch (_error) {}
            return values;
            """,
            OAUTH_CAPTURE_PREFIX,
        )
    except Exception:
        return None

    for value in values if isinstance(values, list) else []:
        if not isinstance(value, str) or "access_token=" not in value:
            continue
        fragment = value
        if fragment.startswith(OAUTH_CAPTURE_PREFIX):
            fragment = fragment[len(OAUTH_CAPTURE_PREFIX) :]
        fragment = fragment.lstrip("#")
        token = extract_access_token_from_url(f"https://hrs.invalid/#{fragment}")
        if token:
            log("Microsoft Graph token captured from the OAuth redirect.")
            return token
    return None


def wait_for_access_token_in_current_url(driver, timeout_seconds: int = 12) -> str | None:
    deadline = time.time() + timeout_seconds
    while time.time() < deadline:
        try:
            token = extract_access_token_from_oauth_capture(driver)
            if token:
                log("Microsoft Graph token acquired from Microsoft redirect URL.")
                return token
        except Exception:
            pass
        time.sleep(0.5)
    return None


def click_stay_signed_in_confirmation(driver) -> bool:
    try:
        body_text = (driver.find_element(By.TAG_NAME, "body").text or "").lower()
    except Exception:
        body_text = ""
    if "stay signed in" not in body_text and "keep me signed in" not in body_text:
        return False
    selectors = [
        (By.ID, "idSIButton9"),
        (By.CSS_SELECTOR, "input[type='submit']"),
        (By.XPATH, "//button[contains(., 'Yes') or contains(., 'Continue')]"),
    ]
    for selector in selectors:
        try:
            button = WebDriverWait(driver, 2).until(EC.element_to_be_clickable(selector))
            button.click()
            log("Clicked stay-signed-in confirmation.")
            return True
        except TimeoutException:
            continue
        except StaleElementReferenceException:
            continue
    return False


def microsoft_sign_in_error_message(driver) -> str | None:
    """Return a safe, actionable message for a visible Microsoft sign-in failure."""
    try:
        body = driver.find_element(By.TAG_NAME, "body")
        body_text = " ".join((getattr(body, "text", "") or "").lower().split())
    except (AttributeError, NoSuchElementException, NoSuchWindowException, WebDriverException):
        return None

    if any(
        marker in body_text
        for marker in (
            "your account or password is incorrect",
            "incorrect account or password",
            "aadsts50126",
        )
    ):
        return (
            "Microsoft rejected the saved username or password. "
            "Open Settings, Calendar, save the current Microsoft password, then sync again."
        )
    if any(
        marker in body_text
        for marker in (
            "we couldn't find an account with that username",
            "this username may be incorrect",
            "aadsts50034",
        )
    ):
        return (
            "Microsoft could not find the saved account. "
            "Open Settings, Calendar, and verify the saved username."
        )
    if "password has expired" in body_text or "change your password" in body_text:
        return (
            "The Microsoft password has expired and must be changed before meetings can sync."
        )
    if "account has been locked" in body_text or "account is locked" in body_text:
        return "The Microsoft account is locked. Unlock it before trying meeting sync again."
    if "tried to sign in too many times" in body_text:
        return (
            "Microsoft temporarily blocked sign-in after too many attempts. "
            "Wait a few minutes, update the saved password, and try again."
        )
    if "you can't get there from here" in body_text:
        return (
            "Microsoft blocked this background sign-in because of an organizational access policy."
        )
    return None


def raise_for_microsoft_sign_in_error(driver) -> None:
    message = microsoft_sign_in_error_message(driver)
    if message:
        raise RuntimeError(message)


def duo_request_state(driver, action: str) -> tuple[str, str | None]:
    """Inspect the DUO prompt after clicking Push/Call without exposing account data."""
    try:
        body = driver.find_element(By.TAG_NAME, "body")
        body_text = " ".join((getattr(body, "text", "") or "").lower().split())
    except (AttributeError, NoSuchElementException, NoSuchWindowException, WebDriverException):
        return "pending", None

    if any(
        marker in body_text
        for marker in ("login timed out", "session timed out", "session has expired")
    ):
        return (
            "error",
            "The DUO login window expired before verification completed. Start meeting sync again and choose Push or Call promptly.",
        )
    if any(
        marker in body_text
        for marker in (
            "request was denied",
            "login request denied",
            "authentication denied",
        )
    ):
        return "error", "The DUO verification request was denied. Start meeting sync again."
    if any(
        marker in body_text
        for marker in (
            "error sending",
            "could not send",
            "unable to send",
            "an error was encountered",
        )
    ):
        return "error", "DUO could not deliver the verification request. Try the phone-call option."
    if any(
        marker in body_text
        for marker in (
            "incorrect passcode",
            "invalid passcode",
            "passcode is incorrect",
        )
    ):
        return "error", "DUO rejected the passcode. Generate a new code in Duo Mobile and try again."

    if action == "push" and any(
        marker in body_text
        for marker in (
            "pushed a login request to your device",
            "check for a duo push",
            "push request sent",
        )
    ):
        if "check for duo push requests manually" in body_text:
            return "manual", None
        return "sent", None
    if action == "call" and any(
        marker in body_text
        for marker in (
            "calling your phone",
            "phone call initiated",
            "call request sent",
        )
    ):
        return "sent", None
    if action == "passcode" and any(
        marker in body_text for marker in ("logging you in", "passcode accepted")
    ):
        return "sent", None
    return "pending", None


def raise_for_duo_error(driver) -> None:
    state, message = duo_request_state(driver, "push")
    if state == "error" and message:
        raise RuntimeError(message)


def wait_for_duo_request_confirmation(
    driver, action: str, timeout_seconds: int = 12
) -> str:
    deadline = time.time() + timeout_seconds
    while time.time() < deadline:
        state, message = duo_request_state(driver, action)
        if state == "error" and message:
            raise RuntimeError(message)
        if state in {"sent", "manual"}:
            return state
        try:
            host = (urlparse(driver.current_url or "").hostname or "").lower()
            if host and not host.endswith("duosecurity.com"):
                # A very fast approval can redirect before the confirmation text is rendered.
                return "redirected"
        except (NoSuchWindowException, WebDriverException):
            return "redirected"
        time.sleep(0.25)
    raise RuntimeError(
        "DUO did not confirm that the verification request was delivered. Try meeting sync again or choose the phone-call option."
    )


def extract_access_token_from_all_windows(driver) -> str | None:
    # Chrome performance events preserve the full OAuth redirect URL even when the
    # Graph Explorer SPA immediately removes its fragment from the address bar.
    token = extract_access_token_from_performance_log(driver)
    if token:
        return token

    try:
        handles = list(driver.window_handles)
    except (NoSuchWindowException, WebDriverException):
        handles = []
    for handle in handles:
        try:
            driver.switch_to.window(handle)
            token = extract_access_token_from_oauth_capture(driver)
            if token:
                return token
            token = extract_access_token(driver)
            if token:
                return token
            host = (urlparse(driver.current_url or "").hostname or "").lower()
            if host == "developer.microsoft.com":
                token = extract_access_token_from_indexeddb(driver)
                if token:
                    return token
        except (NoSuchWindowException, WebDriverException, ProtocolError, OSError):
            continue
    return None


def wait_for_microsoft_oauth_redirect(
    driver, timeout_seconds: int = DUO_MICROSOFT_REDIRECT_TIMEOUT_SECONDS
) -> str | None:
    deadline = time.time() + timeout_seconds
    last_log = 0.0
    last_graph_query = 0.0
    while time.time() < deadline:
        raise_for_microsoft_sign_in_error(driver)
        raise_for_duo_error(driver)
        token = extract_access_token_from_all_windows(driver)
        if token:
            log("Microsoft Graph token captured after DUO approval.")
            return token
        now = time.time()
        if now - last_graph_query >= 2:
            try:
                if find_graph_explorer_window(driver):
                    # Current Graph Explorer versions use MSAL authorization-code flow and
                    # can keep their cache opaque. An actual Graph query exposes the usable
                    # bearer token in Chrome's network events without reading display text.
                    trigger_graph_query(driver, timeout_seconds=0.5, quiet=True)
                    last_graph_query = now
                    token = extract_access_token_from_performance_log(driver)
                    if token:
                        log("Microsoft Graph token captured from Graph Explorer request.")
                        return token
            except (WebDriverException, ProtocolError, OSError) as exc:
                if not is_browser_transport_error(exc):
                    raise
        try:
            if click_stay_signed_in_confirmation(driver):
                time.sleep(0.25)
                continue
        except (WebDriverException, ProtocolError, OSError) as exc:
            if not is_browser_transport_error(exc):
                raise
        now = time.time()
        if now - last_log > 2:
            remaining = max(1, int(deadline - now + 0.999))
            log(f"Waiting for DUO approval and Microsoft redirect ({remaining}s remaining).")
            last_log = now
        time.sleep(0.25)
    return None


def duo_still_asks(driver) -> bool:
    """Whether a window still shows the page of DUO, so that nobody has approved the sign-in yet."""
    try:
        handles = list(driver.window_handles)
    except (NoSuchWindowException, WebDriverException, ProtocolError, OSError):
        return False
    for handle in handles:
        try:
            driver.switch_to.window(handle)
            frames = driver.find_elements(By.CSS_SELECTOR, "iframe, frame")
            for address in [driver.current_url, *(frame.get_attribute("src") for frame in frames)]:
                host = (urlparse(address or "").hostname or "").lower()
                if host == "duosecurity.com" or host.endswith(".duosecurity.com"):
                    return True
        except (NoSuchWindowException, WebDriverException, ProtocolError, OSError):
            continue
    return False


def missing_duo_redirect_message(driver) -> str:
    if duo_still_asks(driver):
        return "DUO verification timed out. Start a new sync."
    return (
        "DUO was approved, but Graph Explorer did not complete its Microsoft token exchange within "
        f"{DUO_MICROSOFT_REDIRECT_TIMEOUT_SECONDS} seconds. Try meeting sync again."
    )


def collect_token_candidates_from_object(data, source: str, key: str) -> list[dict]:
    candidates = []
    if isinstance(data, str):
        token = normalize_token_value(data)
        if token.count(".") == 2:
            candidates.append({"source": source, "key": key, "token": token})
        return candidates
    if isinstance(data, list):
        for index, value in enumerate(data[:50]):
            candidates.extend(collect_token_candidates_from_object(value, source, f"{key}[{index}]"))
        return candidates
    if not isinstance(data, dict):
        return candidates
    credential_type = data.get("credentialType")
    target = data.get("target") or data.get("scopes") or data.get("scope")
    for token_key in ("secret", "accessToken", "access_token"):
        token = normalize_token_value(data.get(token_key))
        if token:
            candidates.append({
                "source": source,
                "key": f"{key}.{token_key}",
                "credentialType": credential_type,
                "target": target,
                "token": token,
            })
    for child_key, value in data.items():
        if child_key in {"secret", "accessToken", "access_token", "idToken", "id_token"}:
            continue
        candidates.extend(collect_token_candidates_from_object(value, source, f"{key}.{child_key}"))
    return candidates


def select_calendar_token(candidates: list[dict], context: str) -> str | None:
    for candidate in candidates:
        token = normalize_token_value(candidate.get("token"))
        if looks_like_graph_access_token(token):
            log(f"Microsoft Graph token acquired from {context}.")
            return token
    return None


def extract_bearer_token_from_headers(headers: object) -> str | None:
    if not isinstance(headers, dict):
        return None
    for key, value in headers.items():
        if str(key).lower() not in {"authorization", "proxy-authorization"}:
            continue
        token = normalize_token_value(value if isinstance(value, str) else None)
        if looks_like_graph_access_token(token):
            return token
    return None


def extract_access_token_from_performance_entries(entries: object) -> str | None:
    if not isinstance(entries, list):
        return None
    for entry in entries:
        if not isinstance(entry, dict):
            continue
        raw_message = entry.get("message")
        try:
            message = json.loads(raw_message) if isinstance(raw_message, str) else raw_message
        except Exception:
            continue
        if not isinstance(message, dict):
            continue
        payload = message.get("message") if isinstance(message.get("message"), dict) else message
        if not isinstance(payload, dict):
            continue
        method = str(payload.get("method") or "")
        params = payload.get("params") if isinstance(payload.get("params"), dict) else {}
        if method == "Page.frameNavigated":
            frame = params.get("frame") if isinstance(params.get("frame"), dict) else {}
            token = extract_access_token_from_url(frame.get("url"))
            if token:
                return token
            continue
        if method in {"Target.targetCreated", "Target.targetInfoChanged"}:
            target = params.get("targetInfo") if isinstance(params.get("targetInfo"), dict) else {}
            token = extract_access_token_from_url(target.get("url"))
            if token:
                return token
            continue
        if method not in {"Network.requestWillBeSent", "Network.requestWillBeSentExtraInfo"}:
            continue
        token = extract_bearer_token_from_headers(params.get("headers"))
        if token:
            return token
        request = params.get("request") if isinstance(params.get("request"), dict) else {}
        token = extract_bearer_token_from_headers(request.get("headers"))
        if token:
            return token
        token = extract_access_token_from_url(request.get("url"))
        if token:
            return token
    return None


def extract_access_token_from_performance_log(driver) -> str | None:
    try:
        entries = driver.get_log("performance")
    except Exception:
        return None
    token = extract_access_token_from_performance_entries(entries)
    if token:
        log("Microsoft Graph token acquired from authenticated Graph request.")
    return token


def extract_access_token_from_indexeddb(driver) -> str | None:
    try:
        candidates = driver.execute_async_script(
            """
            const done = arguments[arguments.length - 1];
            const output = [];
            const maxCandidates = 80;
            const scan = (value, path, depth = 0) => {
              if (output.length >= maxCandidates || depth > 8 || value == null) return;
              if (typeof value === 'string') {
                if (value.includes('.') || value.includes('AccessToken') || value.includes('graph.microsoft.com')) {
                  output.push({key: path, value});
                }
                return;
              }
              if (Array.isArray(value)) {
                for (let index = 0; index < value.length && index < 50; index += 1) scan(value[index], `${path}[${index}]`, depth + 1);
                return;
              }
              if (typeof value !== 'object') return;
              for (const [key, child] of Object.entries(value)) scan(child, `${path}.${key}`, depth + 1);
            };
            const readStore = (db, storeName) => new Promise(resolve => {
              const rows = [];
              let count = 0;
              try {
                const tx = db.transaction(storeName, 'readonly');
                const store = tx.objectStore(storeName);
                const request = store.openCursor();
                request.onerror = () => resolve(rows);
                request.onsuccess = event => {
                  const cursor = event.target.result;
                  if (!cursor || count >= 400) return resolve(rows);
                  rows.push({key: String(cursor.key), value: cursor.value});
                  count += 1;
                  cursor.continue();
                };
              } catch (_error) {
                resolve(rows);
              }
            });
            const openDatabase = name => new Promise(resolve => {
              try {
                const request = indexedDB.open(name);
                request.onerror = () => resolve(null);
                request.onsuccess = () => resolve(request.result);
                request.onblocked = () => resolve(null);
              } catch (_error) {
                resolve(null);
              }
            });
            (async () => {
              try {
                if (!window.indexedDB || !indexedDB.databases) return done([]);
                const databases = await indexedDB.databases();
                for (const databaseInfo of databases) {
                  if (output.length >= maxCandidates) break;
                  const dbName = databaseInfo && databaseInfo.name;
                  if (!dbName) continue;
                  const db = await openDatabase(dbName);
                  if (!db) continue;
                  for (const storeName of Array.from(db.objectStoreNames || [])) {
                    if (output.length >= maxCandidates) break;
                    const rows = await readStore(db, storeName);
                    for (const row of rows) {
                      scan(row.value, `${dbName}.${storeName}.${row.key}`);
                      if (output.length >= maxCandidates) break;
                    }
                  }
                  db.close();
                }
                done(output);
              } catch (_error) {
                done([]);
              }
            })();
            """
        )
    except Exception as exc:
        log(f"Failed to read token candidates from IndexedDB: {exc}")
        return None
    normalized_candidates = []
    if not isinstance(candidates, list):
        return None
    for index, candidate in enumerate(candidates):
        if not isinstance(candidate, dict):
            continue
        value = candidate.get("value")
        key = str(candidate.get("key") or f"candidate_{index}")[:120]
        if isinstance(value, str):
            try:
                parsed = json.loads(value)
                normalized_candidates.extend(collect_token_candidates_from_object(parsed, "indexeddb", key))
                continue
            except Exception:
                pass
        normalized_candidates.extend(collect_token_candidates_from_object(value, "indexeddb", key))
    return select_calendar_token(normalized_candidates, "IndexedDB")


def graph_secret_from_token_record(record: dict) -> str | None:
    secret = normalize_token_value(record.get("secret"))
    if not looks_like_graph_access_token(secret):
        return None
    target = (record.get("target") or record.get("scopes") or "").lower()
    if target and "graph.microsoft.com" not in target:
        return None
    return secret


def extract_token_from_object(data: dict) -> str | None:
    for key in ("secret", "accessToken", "access_token"):
        value = normalize_token_value(data.get(key))
        if looks_like_graph_access_token(value):
            return value
    for value in data.values():
        if isinstance(value, dict):
            token = extract_token_from_object(value)
            if token:
                return token
    return None


def extract_access_token(driver) -> str | None:
    try:
        entries = driver.execute_script(
            "return Object.entries(window.localStorage || {}).concat(Object.entries(window.sessionStorage || {}));"
        )
    except Exception as exc:
        log(f"Failed to read storage for token: {exc}")
        return None

    candidates = []
    tokens = []
    for _key, raw in entries:
        if not raw:
            continue
        storage_key = str(_key)[:120]
        try:
            data = json.loads(raw)
        except Exception:
            raw_token = normalize_token_value(raw)
            if raw_token.count(".") == 2:
                candidates.append({"source": "browser_storage_raw", "key": storage_key, "token": raw_token})
            continue
        if isinstance(data, dict):
            candidates.extend(collect_token_candidates_from_object(data, "browser_storage", storage_key))
            if data.get("credentialType") == "AccessToken":
                tokens.append(data)
            else:
                for value in data.values():
                    if isinstance(value, dict) and value.get("credentialType") == "AccessToken":
                        tokens.append(value)
    for token in tokens:
        secret = graph_secret_from_token_record(token)
        if secret:
            return secret
    for token in tokens:
        secret = normalize_token_value(token.get("secret"))
        if looks_like_graph_access_token(secret):
            return secret
    selected = select_calendar_token(candidates, "browser storage")
    if selected:
        return selected
    for _key, raw in entries:
        if not raw:
            continue
        try:
            data = json.loads(raw)
        except Exception:
            continue
        if isinstance(data, dict):
            secret = extract_token_from_object(data)
            if secret:
                return secret
    return None


def wait_for_access_token(driver, timeout_seconds: int = 20, include_indexeddb: bool = True) -> str | None:
    deadline = time.time() + timeout_seconds
    while time.time() < deadline:
        token = extract_access_token_from_oauth_capture(driver)
        if token:
            return token
        token = extract_access_token_from_performance_log(driver)
        if token:
            return token
        token = extract_access_token(driver)
        if token:
            return token
        if include_indexeddb:
            token = extract_access_token_from_indexeddb(driver)
            if token:
                return token
        time.sleep(1.0)
    return None


def click_first_available(driver, selectors: list[tuple[str, str]], timeout_seconds: int = 5) -> bool:
    for selector in selectors:
        try:
            element = WebDriverWait(driver, timeout_seconds).until(
                EC.element_to_be_clickable(selector)
            )
            element.click()
            return True
        except TimeoutException:
            continue
        except StaleElementReferenceException:
            continue
    return False


def open_access_token_panel(driver) -> bool:
    selectors = [
        (By.XPATH, '//*[@id="request-area"]/div[1]/div[1]/div/button[4]'),
        (By.XPATH, "//button[contains(., 'Access token')]"),
        (By.CSS_SELECTOR, "button[aria-label='Access token']"),
    ]
    if not click_first_available(driver, selectors, 6):
        log("Graph Explorer access token panel not found.")
        return False
    log("Opened Graph Explorer access token panel.")
    time.sleep(1)
    return True


def trigger_token_request(driver) -> None:
    trigger_graph_query(driver)
    open_access_token_panel(driver)


def trigger_graph_query(
    driver, timeout_seconds: float = 4, quiet: bool = False
) -> bool:
    selectors = [
        (By.XPATH, "//button[contains(., 'Run query') or contains(., 'Run Query')]"),
        (By.CSS_SELECTOR, "button[aria-label*='Run query' i]"),
        (By.CSS_SELECTOR, "button[data-testid*='run' i]"),
    ]
    if click_first_available(driver, selectors, timeout_seconds):
        log("Triggered an authenticated Graph Explorer request.")
        return True
    if not quiet:
        log("Graph Explorer run-query control not found. Continuing token recovery.")
    return False


def extract_token_from_dom(driver) -> str | None:
    try:
        raw_candidates = driver.execute_script(
            """
            const candidates = [];
            const seen = new Set();
            const addCandidate = (value, source, key) => {
              if (typeof value !== 'string') return false;
              const matches = value.match(/[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+/g) || [];
              for (const match of matches) {
                if (seen.has(match)) continue;
                seen.add(match);
                candidates.push({ source, key, token: match });
                if (candidates.length >= 80) return;
              }
            };
            const fields = Array.from(document.querySelectorAll('input, textarea'));
            fields.forEach((field, index) => {
              const value = field.value || field.getAttribute('value') || '';
              addCandidate(value, field.tagName.toLowerCase(), `field_${index}`);
            });
            const text = document.body ? document.body.innerText : '';
            addCandidate(text, 'body', 'innerText');
            return candidates;
            """
        )
        candidates = raw_candidates if isinstance(raw_candidates, list) else []
        token = select_calendar_token(candidates, "Graph Explorer access token panel")
        if token:
            return token
        if candidates:
            sample = normalize_token_value(candidates[0].get("token"))
            log(f"No usable calendar token in Graph Explorer panel. first_reason={token_rejection_reason(sample)}")
    except Exception as exc:
        log(f"Failed to read token from DOM: {exc}")
    return None


def try_select_account_tile(driver, username: str | None, only_this: bool = False) -> bool:
    def click_first(elements: list) -> bool:
        for element in elements:
            try:
                text = (element.text or "").strip().lower()
                if "use another account" in text:
                    continue
                if only_this and username.lower() not in (line.strip() for line in text.splitlines()):
                    continue
                element.click()
                return True
            except Exception:
                continue
        return False

    selectors = []
    if username:
        safe_username = username.lower()
        selectors.append(
            (
                By.XPATH,
                "//div[@role='button'][.//*[contains(translate(text(),"
                " 'ABCDEFGHIJKLMNOPQRSTUVWXYZ','abcdefghijklmnopqrstuvwxyz'),"
                f" '{safe_username}')]]",
            )
        )
        selectors.append(
            (
                By.XPATH,
                f"//*[contains(text(), '{username}')]/ancestor::div[@role='button'][1]",
            )
        )
    selectors.append((By.CSS_SELECTOR, "div[data-test-id='accountTile']"))
    selectors.append((By.CSS_SELECTOR, "div[data-test-id='tile']"))
    selectors.append((By.CSS_SELECTOR, "#tilesHolder div[role='button']"))
    selectors.append((By.CSS_SELECTOR, "#tilesHolder div[role='listitem']"))
    selectors.append((By.CSS_SELECTOR, "div[role='option']"))

    for selector in selectors:
        try:
            elements = driver.find_elements(*selector)
        except Exception:
            elements = []
        if elements:
            if click_first(elements):
                return True
    return False


def click_graph_sign_in(driver) -> bool:
    selectors = [
        (
            By.CSS_SELECTOR,
            "#root > div > div > div.___1cj2dat.f22iagw.f122n59.f1869bpl.f4ey0zi.ff2sm71.f1db7c0c.febqm8h > div.___cnp5r70.f22iagw.f122n59.f1l02sjl.f1immsc2.f1q8lukm > button:nth-child(10)",
        ),
        (By.XPATH, "//button[contains(., 'Sign in') or contains(., 'Sign In')]"),
        (By.CSS_SELECTOR, "button[aria-label*='Sign in' i]"),
    ]
    for selector in selectors:
        try:
            button = WebDriverWait(driver, 6).until(EC.element_to_be_clickable(selector))
            button.click()
            return True
        except TimeoutException:
            continue
    return False


def find_graph_explorer_window(driver) -> bool:
    for handle in driver.window_handles:
        try:
            driver.switch_to.window(handle)
            if "Graph Explorer" in driver.title or "developer.microsoft.com" in (driver.current_url or ""):
                return True
        except NoSuchWindowException:
            continue
    return False


def find_login_window(driver) -> bool:
    for handle in driver.window_handles:
        try:
            driver.switch_to.window(handle)
            title = driver.title or ""
            current_url = driver.current_url or ""
            if "Sign in" in title or "login.microsoftonline.com" in current_url:
                return True
        except NoSuchWindowException:
            continue
    return False


def wait_for_login_window(driver, timeout_seconds: int = 20) -> bool:
    deadline = time.time() + timeout_seconds
    last_log = 0.0
    while time.time() < deadline:
        if find_login_window(driver):
            return True
        now = time.time()
        if now - last_log > 8:
            log("Waiting for Microsoft sign-in window.")
            last_log = now
        time.sleep(0.5)
    return False


def is_browser_transport_error(exc: Exception) -> bool:
    message = repr(exc).lower()
    return any(
        term in message
        for term in [
            "no such window",
            "target window already closed",
            "web view not found",
            "connection reset",
            "connection refused",
            "connection broken",
            "protocolerror",
            "invalid session",
            "session deleted",
            "disconnected",
            "failed to decode response",
        ]
    )


def restart_graph_driver(driver, browser: str, headless: bool, reason: str):
    log(f"Restarting browser automation for token recovery. reason={str(reason)[:180]}")
    try:
        driver.quit()
    except Exception:
        pass
    last_error = None
    for attempt in range(1, 4):
        try:
            new_driver = build_driver(browser, headless)
            new_driver.get(GRAPH_EXPLORER_URL)
            WebDriverWait(new_driver, 30).until(
                EC.presence_of_element_located((By.TAG_NAME, "body"))
            )
            log("Graph Explorer reloaded after browser automation restart.")
            return new_driver
        except Exception as exc:
            last_error = exc
            if attempt >= 3 or not is_browser_transport_error(exc):
                raise
            time.sleep(0.75)
    raise RuntimeError(f"Could not restart Graph Explorer: {last_error}")


def wait_for_graph_explorer_after_duo(driver, timeout_seconds: int = 60) -> bool:
    deadline = time.time() + timeout_seconds
    last_log = 0.0
    while time.time() < deadline:
        try:
            if find_graph_explorer_window(driver):
                return True
        except (WebDriverException, ProtocolError, OSError) as exc:
            if not is_browser_transport_error(exc):
                raise
        now = time.time()
        if now - last_log > 10:
            log("Waiting for Microsoft sign-in to return to Graph Explorer after DUO approval.")
            last_log = now
        time.sleep(1.0)
    try:
        driver.get(GRAPH_EXPLORER_URL)
        WebDriverWait(driver, 30).until(EC.presence_of_element_located((By.TAG_NAME, "body")))
        log("Reloaded Graph Explorer after DUO approval.")
        return True
    except Exception as exc:
        log(f"Failed to reload Graph Explorer after DUO approval. {exc}")
        return False


def sign_in_with_browser(browser: str, headless: bool, anybody: bool) -> tuple[str | None, bool]:
    """The token, and whether the saved user name was used to get it. Without `anybody` no other account is chosen."""
    username = os.getenv("MS_USERNAME", "").strip()
    password = os.getenv("MS_PASSWORD", "")
    named = False
    duo_clicked = False
    auth_window_closed = False

    log(f"Opening {browser.title()} for Microsoft Graph authentication.")
    driver = build_driver(browser, headless)
    try:
        driver.get(GRAPH_EXPLORER_URL)
        WebDriverWait(driver, 30).until(EC.presence_of_element_located((By.TAG_NAME, "body")))
        log("Graph Explorer loaded.")

        access_token = wait_for_access_token(driver, 10)
        if access_token:
            log("Using existing Microsoft session.")
            return access_token, named

        # Start from Graph Explorer's own MSAL flow. It owns the PKCE verifier and can
        # exchange Microsoft's post-DUO authorization code. A hand-built implicit-flow
        # URL now returns to Graph Explorer without a token in this tenant.
        log("Starting Graph Explorer Microsoft sign-in in the background.")
        sign_in_clicked = click_graph_sign_in(driver)
        if sign_in_clicked:
            log("Clicked Graph Explorer sign-in.")
            login_window_found = wait_for_login_window(driver, 20)
        else:
            login_window_found = False
            log("Graph Explorer sign-in button not found. Checking existing session.")

        if sign_in_clicked:
            if not login_window_found:
                log("Graph Explorer sign-in did not expose Microsoft login. Opening direct Microsoft Graph authorization.")
                driver.get(build_direct_graph_authorize_url())
                WebDriverWait(driver, 30).until(EC.presence_of_element_located((By.TAG_NAME, "body")))
                access_token = wait_for_access_token_in_current_url(driver, 4)
                if access_token:
                    return access_token, named
                login_window_found = wait_for_login_window(driver, 20)
            if login_window_found:
                WebDriverWait(driver, 20).until(EC.presence_of_element_located((By.TAG_NAME, "body")))
                if browser == "safari":
                    dismiss_safari_cookie_prompt()

                account_picked = False
                username_field = None
                try:
                    username_field = WebDriverWait(driver, 8).until(
                        EC.presence_of_element_located((By.NAME, "loginfmt"))
                    )
                except TimeoutException:
                    account_picked = try_select_account_tile(driver, username if username else None, not anybody)
                    if account_picked:
                        log("Selected existing account tile.")
                        named = not anybody
                    elif not anybody:
                        return None, named

                if username_field:
                    if not username:
                        log("Username required but MS_USERNAME is empty.")
                    else:
                        username_field.send_keys(username)
                        username_field.send_keys(Keys.RETURN)
                        named = True
                elif not account_picked:
                    log("Username field not found. Reusing current browser session.")
                    if find_graph_explorer_window(driver):
                        access_token = wait_for_access_token(driver, 20)
                        if access_token:
                            log("Recovered Graph access token from existing session.")
                            return access_token, named
                password_field = None
                try:
                    password_field = WebDriverWait(driver, 8).until(
                        EC.presence_of_element_located((By.NAME, "passwd"))
                    )
                except TimeoutException:
                    password_field = None
                except (NoSuchWindowException, WebDriverException) as exc:
                    if isinstance(exc, NoSuchWindowException) or is_browser_transport_error(exc):
                        auth_window_closed = True
                    log(f"Password step unavailable after account selection. Continuing. reason={exc.__class__.__name__}")

                password_used = False
                if password_field:
                    if not password:
                        log("Password required but MS_PASSWORD is empty.")
                    else:
                        password_field.send_keys(password)
                        password_field.send_keys(Keys.RETURN)
                        password_used = True

                try:
                    time.sleep(2)
                    raise_for_microsoft_sign_in_error(driver)
                    sign_in_button_after_password = WebDriverWait(driver, 6).until(
                        EC.element_to_be_clickable((By.ID, "idSIButton9"))
                    )
                    sign_in_button_after_password.click()
                    if password_used:
                        log("Clicked sign-in button after password.")
                    else:
                        log("Clicked continue button after account selection.")
                except TimeoutException:
                    pass
                except StaleElementReferenceException:
                    try:
                        sign_in_button_after_password = WebDriverWait(driver, 6).until(
                            EC.element_to_be_clickable((By.ID, "idSIButton9"))
                        )
                        sign_in_button_after_password.click()
                    except Exception:
                        log("Failed to click final sign-in button. Continuing.")
                except (NoSuchWindowException, WebDriverException) as exc:
                    if isinstance(exc, NoSuchWindowException) or is_browser_transport_error(exc):
                        auth_window_closed = True
                    log(f"Microsoft continue step unavailable. Continuing. reason={exc.__class__.__name__}")

                raise_for_microsoft_sign_in_error(driver)
                if auth_window_closed:
                    log("Microsoft auth window closed before DUO inspection. Continuing token recovery from Graph Explorer.")
                else:
                    try:
                        WebDriverWait(driver, 10).until(
                            lambda current_driver: find_duo_action_button(current_driver, "push")
                            or find_duo_action_button(current_driver, "call")
                            or find_duo_action_button(current_driver, "passcode")
                        )
                        duo_action, duo_passcode = request_duo_action()
                        try:
                            if duo_action == "passcode":
                                if not duo_passcode:
                                    raise RuntimeError("Enter a valid numeric DUO passcode.")
                                log("Submitting DUO passcode.")
                                submit_duo_passcode(driver, duo_passcode)
                                delivery_state = wait_for_duo_request_confirmation(
                                    driver, duo_action
                                )
                            else:
                                duo_action_button = WebDriverWait(driver, 10).until(
                                    lambda current_driver: find_duo_action_button(
                                        current_driver, duo_action
                                    )
                                )
                                state_before_click, duo_error = duo_request_state(
                                    driver, duo_action
                                )
                                if state_before_click == "error" and duo_error:
                                    raise RuntimeError(duo_error)
                                action_label = "phone call" if duo_action == "call" else "push"
                                log(f"Requesting DUO {action_label}.")
                                duo_action_button.click()
                                delivery_state = wait_for_duo_request_confirmation(
                                    driver, duo_action
                                )
                        except TimeoutException as exc:
                            action_label = {
                                "call": "phone call",
                                "push": "push",
                                "passcode": "passcode",
                            }[duo_action]
                            raise RuntimeError(
                                f"The DUO {action_label} button is not available on the sign-in page."
                            ) from exc
                        duo_clicked = True
                        if duo_action == "passcode":
                            log("DUO passcode accepted.")
                            log("Waiting for Microsoft sign-in to finish.")
                        elif duo_action == "call":
                            log("DUO phone call request confirmed by DUO.")
                            log("Waiting for DUO phone call approval.")
                        else:
                            log("DUO push request confirmed by DUO.")
                            if delivery_state == "manual":
                                log(
                                    "Open Duo Mobile manually if no notification appears."
                                )
                            log("Waiting for DUO approval in Duo Mobile.")
                        driver.switch_to.default_content()
                    except TimeoutException:
                        raise_for_microsoft_sign_in_error(driver)
                        log("DUO verification buttons not found. Continuing.")
                    except (NoSuchWindowException, WebDriverException, ProtocolError, OSError) as exc:
                        if isinstance(exc, NoSuchWindowException) or is_browser_transport_error(exc):
                            auth_window_closed = True
                            log(
                                "Microsoft auth window closed while checking DUO. "
                                "Continuing token recovery from Graph Explorer."
                            )
                        else:
                            raise

                if duo_clicked:
                    log(
                        "Waiting up to "
                        f"{DUO_MICROSOFT_REDIRECT_TIMEOUT_SECONDS} seconds for "
                        "DUO approval and the Microsoft redirect."
                    )
                    access_token = wait_for_microsoft_oauth_redirect(
                        driver, DUO_MICROSOFT_REDIRECT_TIMEOUT_SECONDS
                    )
                    if not access_token:
                        raise RuntimeError(missing_duo_redirect_message(driver))
                elif not auth_window_closed:
                    click_stay_signed_in_confirmation(driver)
                    access_token = wait_for_microsoft_oauth_redirect(driver, 20)
                else:
                    access_token = None
                if access_token:
                    return access_token, named
            else:
                log("Microsoft sign-in window not detected. Continuing Graph token recovery.")

        try:
            graph_window_found = find_graph_explorer_window(driver)
            if not graph_window_found:
                driver.get(GRAPH_EXPLORER_URL)
                WebDriverWait(driver, 20).until(EC.presence_of_element_located((By.TAG_NAME, "body")))
        except Exception as exc:
            if not is_browser_transport_error(exc):
                raise
            driver = restart_graph_driver(driver, browser, headless, str(exc))

        log("Waiting for Graph access token.")
        try:
            trigger_graph_query(driver)
            access_token = wait_for_access_token(driver, 30, include_indexeddb=True)
            if not access_token:
                log("Triggering token request from Graph Explorer UI.")
                trigger_token_request(driver)
                access_token = wait_for_access_token(driver, 30, include_indexeddb=True)
            if not access_token:
                access_token = extract_token_from_dom(driver)
        except Exception as exc:
            if not is_browser_transport_error(exc):
                raise
            driver = restart_graph_driver(driver, browser, headless, str(exc))
            trigger_graph_query(driver)
            access_token = wait_for_access_token(driver, 30, include_indexeddb=True)
            if not access_token:
                trigger_token_request(driver)
                access_token = wait_for_access_token(driver, 30, include_indexeddb=True)
            if not access_token:
                access_token = extract_token_from_dom(driver)

        if not access_token:
            raise RuntimeError("Failed to obtain Graph access token from browser automation.")
        access_token = normalize_token_value(access_token)
        if not looks_like_graph_access_token(access_token):
            raise RuntimeError(
                "Graph Explorer returned an invalid Microsoft Graph access token. "
                f"reason={token_rejection_reason(access_token)}"
            )
        log("Graph access token acquired.")
        return access_token, named
    finally:
        driver.quit()


def account_of(token: str, username: str) -> tuple[str, bool]:
    """The id of the account that this token belongs to, and whether it has this user name."""
    claims = decode_jwt_payload(token)
    names = [claims.get("upn"), claims.get("unique_name")]
    account = claims.get("oid")
    if username.casefold() not in (str(name).casefold() for name in names):
        # Not every token can be read, and some people sign in with their e-mail address instead.
        try:
            response = requests.get(
                "https://graph.microsoft.com/v1.0/me?$select=id,userPrincipalName,mail",
                headers={"Authorization": f"Bearer {token}"}, timeout=30, allow_redirects=False,
            )
            answer = response.json() if response.status_code == 200 else {}
        except (requests.RequestException, ValueError):
            answer = {}
        if isinstance(answer, dict):
            names = [answer.get("userPrincipalName"), answer.get("mail")]
            account = answer.get("id") or account
    return str(account or ""), username.casefold() in (str(name).casefold() for name in names)


def obtain_graph_token_via_browser(browser: str, headless: bool) -> str:
    """Signs in as the user in Settings. The browser stays signed in, and that can be somebody else."""
    username = os.getenv("MS_USERNAME", "").strip()
    profile = os.getenv("MEETINGS_CHROME_PROFILE", "").strip()
    # The account that this user name signed in as in this profile. Without it nobody knows whose profile it is.
    note = os.path.join(profile, "hrs-account")
    for last_try in (False, True):
        try:
            with open(note, encoding="utf-8") as file:
                known = file.read()
        except OSError:
            known = None
        token, named = sign_in_with_browser(browser, headless, not username or known is not None or last_try)
        if token and not username:
            return token
        if token:
            account, same_name = account_of(token, username)
            if named or same_name or (known is not None and (not known or not account or known == account)):
                if profile:
                    try:
                        with open(note, "w", encoding="utf-8") as file:
                            file.write(account)
                    except OSError:
                        pass
                return token
        log("Signing in again with the saved user name.")
        if os.path.basename(profile).startswith("meetings-chrome-profile"):
            # Windows keeps the files for a moment after the browser has closed.
            for _ in range(25):
                shutil.rmtree(profile, ignore_errors=True)
                if not os.path.exists(profile):
                    break
                time.sleep(0.2)
    raise RuntimeError("Microsoft opened the calendar of another account than the saved user name.")


def ipc_text(value, max_units: int) -> str:
    # Electron validates JS UTF-16 lengths. Never split an astral character.
    if not isinstance(value, str):
        return ""
    return value.strip().encode("utf-16-le", errors="replace")[:max_units * 2].decode("utf-16-le", errors="ignore")


def did_not_take_place(event: dict) -> bool:
    # The word that Outlook puts before the subject of a cancelled meeting is in the organizer's language.
    answer = event.get("responseStatus")
    return event.get("isCancelled") is True or (isinstance(answer, dict) and answer.get("response") == "declined")


def normalize_calendar_events(all_events, timezone_name, attendance_lookup=None):
    meetings = []
    tz = pytz.timezone(timezone_name)
    skipped_events = 0
    left_out = 0
    for index, event in enumerate(all_events):
        try:
            if not isinstance(event, dict):
                skipped_events += 1
                log(f"Skipping malformed calendar event {index + 1}: payload is {type(event).__name__}.")
                continue
            if did_not_take_place(event):
                left_out += 1
                continue

            raw_subject = event.get("subject")
            subject = ipc_text(raw_subject, 500) or "No Subject"
            start_part = event.get("start") if isinstance(event.get("start"), dict) else None
            end_part = event.get("end") if isinstance(event.get("end"), dict) else None
            attendees_raw = event.get("attendees")
            if not isinstance(attendees_raw, list):
                attendees_raw = []

            attendee_names = []
            attendee_emails = []
            for attendee in attendees_raw:
                if not isinstance(attendee, dict):
                    continue
                email_info = attendee.get("emailAddress") or {}
                if not isinstance(email_info, dict):
                    continue
                name = email_info.get("name")
                address = email_info.get("address")
                if isinstance(name, str) and name:
                    attendee_names.append(ipc_text(name.replace(";", ","), 500))
                if isinstance(address, str) and address and len(address.encode("utf-16-le")) <= 640:
                    attendee_emails.append(address)
            # Not a comma: Outlook also writes "Example, Dana".
            attendees = ipc_text("; ".join(attendee_names), 20_000)

            online_meeting = event.get("onlineMeeting") if isinstance(event.get("onlineMeeting"), dict) else {}
            join_url = event.get("onlineMeetingUrl") or online_meeting.get("joinUrl")
            if not isinstance(join_url, str):
                join_url = None

            start_local = parse_event_time(start_part, tz)
            end_local = parse_event_time(end_part, tz)
            if not start_local or not end_local:
                skipped_events += 1
                log(f"Skipping calendar event {index + 1}: invalid times.")
                continue

            attendance_info = attendance_lookup(join_url) if attendance_lookup else None
            attendance_count = attendance_info[0] if attendance_info else None
            attendance_emails = attendance_info[1] if attendance_info else []
            meetings.append(
                {
                    "subject": subject,
                    "startTime": start_local.strftime("%Y-%m-%d %H:%M:%S"),
                    "endTime": end_local.strftime("%Y-%m-%d %H:%M:%S"),
                    "participants": attendees,
                    "attendanceCount": attendance_count,
                    "attendanceEmails": [email for email in attendance_emails if isinstance(email, str) and len(email.encode("utf-16-le")) <= 640][:1000],
                    "attendeeEmails": attendee_emails[:1000],
                }
            )
        except Exception as exc:
            skipped_events += 1
            log(
                "Skipping calendar event after normalization error: "
                f"item={index + 1} reason={exc.__class__.__name__}"
            )

    if skipped_events:
        log(f"Skipped {skipped_events} malformed calendar events.")
    if len(all_events) > left_out and not meetings:
        raise ValueError("Calendar returned events, but none had usable dates.")
    return meetings


def main() -> int:
    args = parse_args()
    stop_with_the_app()
    username = os.getenv("MS_USERNAME", "").strip()
    password = os.getenv("MS_PASSWORD", "")

    start_of_month, end_of_month, month_key = month_range(args.month, args.tz)
    api_url = (
        "https://graph.microsoft.com/v1.0/me/calendarView"
        f"?startDateTime={start_of_month}&endDateTime={end_of_month}"
        "&$select=subject,start,end,attendees,onlineMeeting,onlineMeetingUrl,isCancelled,responseStatus"
        "&$orderby=start/dateTime"
        "&$top=200"
    )
    log(f"Meeting date window: {month_key} ({start_of_month} -> {end_of_month}).")

    access_token = obtain_graph_token_via_browser(args.browser, args.headless)

    headers = {
        "Authorization": f"Bearer {access_token}",
        "Content-Type": "application/json",
        "Prefer": f'outlook.timezone="{args.tz}"',
    }

    log("Fetching calendarView events from Microsoft Graph.")
    all_events = fetch_events(api_url, headers)
    log(f"Microsoft Graph returned {len(all_events)} raw calendar events.")

    attendance_lookup = (lambda url: fetch_attendance(url, headers)) if args.attendance else None
    meetings = normalize_calendar_events(all_events, args.tz, attendance_lookup)

    if args.csv:
        with open(args.csv, "w", newline="", encoding="utf-8") as csvfile:
            writer = csv.DictWriter(
                csvfile,
                fieldnames=[
                    "Meeting Name",
                    "Start Time",
                    "End Time",
                    "Attendance",
                    "Participants",
                ],
            )
            writer.writeheader()
            for meeting in meetings:
                writer.writerow(
                    {
                        "Meeting Name": meeting["subject"],
                        "Start Time": meeting["startTime"],
                        "End Time": meeting["endTime"],
                        "Attendance": ", ".join(meeting.get("attendanceEmails", []))
                        or meeting.get("attendanceCount"),
                        "Participants": meeting["participants"],
                    }
                )

    output = {"month": month_key, "count": len(meetings), "meetings": meetings}
    print(json.dumps(output, ensure_ascii=True))
    return 0


if __name__ == "__main__":
    sys.exit(main())
