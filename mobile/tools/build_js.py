# -*- coding: utf-8 -*-
"""把 src/www/*.js 按文件名顺序拼成 assets/www/app.js(ES5,无打包器)。"""
import hashlib
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "src", "www")
OUT = os.path.join(ROOT, "android", "app", "src", "main", "assets", "www", "app.js")


def main():
    names = sorted(n for n in os.listdir(SRC) if n.endswith(".js"))
    if not names:
        raise SystemExit("src/www 下没有 .js 文件")
    parts = []
    for name in names:
        with open(os.path.join(SRC, name), "rb") as f:
            parts.append(f.read())
    data = b"".join(parts)
    old = b""
    if os.path.exists(OUT):
        with open(OUT, "rb") as f:
            old = f.read()
    with open(OUT, "wb") as f:
        f.write(data)
    changed = "已更新" if old != data else "无变化"
    print("app.js %s: %d 模块, %d 字节, sha %s"
          % (changed, len(names), len(data), hashlib.sha256(data).hexdigest()[:12]))


if __name__ == "__main__":
    main()
