import io
import os
import signal
import subprocess
import sys
import threading
import unittest
from unittest.mock import patch

SCRIPTS = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "scripts"))
sys.path.insert(0, SCRIPTS)
import meetings_fetch

# The real program with a browser that needs a moment to close.
PROGRAM = f'''
import sys, time
sys.path.insert(0, {SCRIPTS!r})
import meetings_fetch
class Browser:
    def get(self, address):
        print("open", flush=True)
        for _ in range(100): time.sleep(0.05)
        print("finished", flush=True)
    def quit(self):
        for _ in range(10): time.sleep(0.05)
        print("closed", flush=True)
meetings_fetch.build_driver = lambda *_: Browser()
sys.exit(meetings_fetch.main())
'''


class DuoLifecycle(unittest.TestCase):
    def test_closed_pipe_never_submits_a_choice(self):
        with patch.object(sys, "stdin", io.StringIO("")):
            with self.assertRaisesRegex(RuntimeError, "not received"):
                meetings_fetch.request_duo_action()

    def test_missing_approval_times_out(self):
        unblock = threading.Event()

        class Waiting:
            @staticmethod
            def readline(limit):
                unblock.wait(timeout=1)
                return ""

        with patch.object(sys, "stdin", Waiting()), patch.object(meetings_fetch, "DUO_CHOICE_TIMEOUT_SECONDS", 0.01):
            try:
                with self.assertRaisesRegex(RuntimeError, "timed out"):
                    meetings_fetch.request_duo_action()
            finally:
                unblock.set()


class StopRequest(unittest.TestCase):
    def ask(self, request):
        child = subprocess.Popen(
            [sys.executable, "-B", "-c", PROGRAM, "--browser", "chrome", "--headless"],
            stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True,
            env={**os.environ, "MEETINGS_STOP_WITH_APP": "1"},
        )
        try:
            self.assertEqual(child.stdout.readline().strip(), "open")
            request(child)
            # A second request in the middle of the closing changes nothing.
            child.stdin.close()
            self.assertEqual(child.stdout.read().split(), ["closed"])
            self.assertEqual(child.wait(timeout=10), 1)
        finally:
            child.kill()
            child.wait()
            child.stdout.close()

    @unittest.skipIf(os.name == "nt", "Windows ends a program without asking it")
    def test_a_signal_closes_the_browser(self):
        self.ask(lambda child: child.send_signal(signal.SIGTERM))

    def test_the_end_of_the_input_closes_the_browser(self):
        self.ask(lambda child: None)
