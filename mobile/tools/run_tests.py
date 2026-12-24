# -*- coding: utf-8 -*-
"""起本地静态服务并依次运行核心 UI 探针(无头 Chrome)。"""
import os
import shutil
import subprocess
import sys
import time
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WWW = os.path.join(ROOT, "android", "app", "src", "main", "assets", "www")
TEST = os.path.join(ROOT, "_test")
PROBES = ["review_ux_probe.py", "word_card_probe.py", "mastery_ui_probe.py",
          "fixes_probe.py", "maimemo_sync_probe.py", "ai_gen_probe.py",
          "bing_trans_probe.py", "ai_reading_probe.py", "ai_reading_bulk_probe.py",
          "glm_reasoning_probe.py"]


def server_up():
    try:
        urllib.request.urlopen("http://127.0.0.1:8765/app.js", timeout=1).read(1)
        return True
    except Exception:
        return False


def main():
    subprocess.run([sys.executable, os.path.join(ROOT, "tools", "build_js.py")], check=True)
    server = None
    if not server_up():
        server = subprocess.Popen([sys.executable, "-m", "http.server", "8765",
                                   "--bind", "127.0.0.1"], cwd=WWW,
                                  stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        for _ in range(50):
            if server_up():
                break
            time.sleep(.1)
        if not server_up():
            raise SystemExit("静态服务没起来")
    before = set(os.listdir(TEST))
    failed = []
    env = os.environ.copy()
    env["PYTHONIOENCODING"] = "utf-8"
    try:
        for name in PROBES:
            print("\n== %s ==" % name, flush=True)
            proc = subprocess.run([sys.executable, os.path.join(TEST, name)],
                                  cwd=ROOT, env=env, stdout=subprocess.PIPE,
                                  stderr=subprocess.STDOUT, text=True,
                                  encoding="utf-8", errors="replace")
            lines = (proc.stdout or "").strip().splitlines()
            print("\n".join(lines[-6:]))
            if proc.returncode != 0 or "失败 0 项" not in (proc.stdout or ""):
                failed.append(name)
    finally:
        if server is not None:
            server.terminate()
            try:
                server.wait(timeout=5)
            except Exception:
                server.kill()
        for name in set(os.listdir(TEST)) - before:
            if name.startswith("profile"):
                shutil.rmtree(os.path.join(TEST, name), ignore_errors=True)
    if failed:
        raise SystemExit("失败的探针: " + ", ".join(failed))
    print("\n全部核心探针通过")


if __name__ == "__main__":
    main()
