"""Exercise a real browser with an isolated profile and real IndexedDB timing."""
from pathlib import Path
import argparse
import os
import shutil
import subprocess
import tempfile
import time

root = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser()
parser.add_argument("page", nargs="?", default="web_motion_smoke.html")
args = parser.parse_args()
page = (root / "tests" / args.page).resolve()
if page.parent != (root / "tests").resolve() or not page.is_file():
    raise SystemExit("Choose an HTML test page in tests/.")
node = shutil.which("node")
if not node:
    raise SystemExit("Node.js 22+ is required for the browser test driver.")
browser = Path(os.environ.get("PROGRAMFILES", "C:/Program Files")) / "Google/Chrome/Application/chrome.exe"
if not browser.exists():
    browser = Path(os.environ.get("PROGRAMFILES(X86)", "C:/Program Files (x86)")) / "Microsoft/Edge/Application/msedge.exe"
hidden = getattr(subprocess, "CREATE_NO_WINDOW", 0)
with tempfile.TemporaryDirectory(prefix="pcs-browser-") as profile:
    process = subprocess.Popen([
        str(browser), "--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check",
        "--disable-background-networking", "--disable-crashpad-for-testing", "--disable-breakpad",
        "--allow-file-access-from-files", f"--user-data-dir={profile}", "--remote-debugging-port=0", page.as_uri(),
    ], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, creationflags=hidden)
    code = 1
    try:
        active_port = Path(profile) / "DevToolsActivePort"
        deadline = time.monotonic() + 10
        while not active_port.exists() and process.poll() is None and time.monotonic() < deadline:
            time.sleep(.05)
        if not active_port.exists():
            raise RuntimeError("Test browser did not start.")
        port = active_port.read_text(encoding="utf-8").splitlines()[0]
        result = subprocess.run([node, str(root / "tests/check_web_page.js"), port, page.name],
                                capture_output=True, text=True, encoding="utf-8", errors="replace",
                                timeout=40, creationflags=hidden)
        print(result.stdout.strip())
        if result.stderr:
            print(result.stderr[-3000:])
        code = result.returncode
    finally:
        try:
            process.wait(timeout=5)
        except subprocess.TimeoutExpired:
            subprocess.run(["taskkill", "/PID", str(process.pid), "/T", "/F"],
                           capture_output=True, creationflags=hidden)
            process.wait(timeout=5)
        time.sleep(.1)
    raise SystemExit(code)
