#!/usr/bin/env python3
# -*- coding: utf-8 -*-
import argparse
import json
import os
import re
import sys
import threading
import time
import traceback
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
PID_FILE = BASE_DIR / "kct-offline-service.pid"
LOG_FILE = BASE_DIR / "server.log"


def setup_logging():
    if LOG_FILE.exists() and LOG_FILE.stat().st_size > 2 * 1024 * 1024:
        try:
            LOG_FILE.write_bytes(LOG_FILE.read_bytes()[-512 * 1024:])
        except OSError:
            pass
    stream = open(LOG_FILE, "a", encoding="utf-8", buffering=1)
    sys.stdout = stream
    sys.stderr = stream
    return stream


setup_logging()


class LocalSentencizer:
    RE_BOUNDARY = re.compile(r'(?<=[.!?])\s+(?=[A-Z"\'(])')

    def __init__(self, pkg=None):
        pass

    def split_sentences(self, text):
        body = (text or "").strip()
        if not body:
            return []
        parts = [p.strip() for p in self.RE_BOUNDARY.split(body) if p.strip()]
        return parts or [body]


def load_translator(threads):
    import argostranslate.package as pkg
    import argostranslate.settings as st
    import argostranslate.translate as tr

    st.device = "cpu"
    st.intra_threads = max(1, min(int(threads), os.cpu_count() or 4))
    installed = [p for p in pkg.get_installed_packages() if p.from_code == "en" and p.to_code == "zh"]
    if not installed:
        raise RuntimeError("未找到 Argos 英中离线模型包 translate-en_zh，请先安装模型包。")
    model_pkg = sorted(installed, key=lambda p: p.package_version, reverse=True)[0]
    translation = tr.get_translation_from_codes("en", "zh")
    node = translation
    overridden = False
    while node is not None:
        if hasattr(node, "sentencizer"):
            node.sentencizer = LocalSentencizer()
            overridden = True
            break
        node = getattr(node, "underlying", None)
    if not overridden:
        raise RuntimeError("未能替换默认分句器，已中止启动以保证纯本地离线。")
    translation.translate("The offline translation service is ready.")
    return translation, model_pkg


def already_running(port):
    import urllib.request
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    try:
        with opener.open(f"http://127.0.0.1:{port}/health", timeout=2) as resp:
            data = json.loads(resp.read().decode("utf-8"))
            return bool(data.get("ok") and data.get("ready"))
    except Exception:
        return False


class OfflineHTTPServer(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True


class Handler(BaseHTTPRequestHandler):
    server_version = "KCTOfflineTranslator/1.0"
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt, *args):
        print(f"[{time.strftime('%Y-%m-%d %H:%M:%S')}] {self.address_string()} {fmt % args}")

    def send_json(self, status, obj):
        self.close_connection = True
        data = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("Connection", "close")
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        path = self.path.split("?", 1)[0]
        if path in ("/health", "/"):
            self.send_json(200, {
                "ok": True,
                "ready": True,
                "engine": "argos-translate",
                "package": self.server.package_label,
                "offline": True,
            })
            return
        self.send_json(404, {"error": "not found"})

    def do_POST(self):
        path = self.path.split("?", 1)[0]
        if path == "/shutdown":
            if self.headers.get("X-KCT-Offline") != "1":
                self.send_json(403, {"error": "forbidden"})
                return
            self.send_json(200, {"ok": True, "stopping": True})
            threading.Timer(0.3, self.server.shutdown).start()
            return
        if path != "/translate":
            self.send_json(404, {"error": "not found"})
            return
        try:
            length = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            length = 0
        if length <= 0 or length > 1024 * 1024:
            self.send_json(400 if length <= 0 else 413, {"error": "请求体大小无效"})
            return
        raw = self.rfile.read(length)
        try:
            payload = json.loads(raw.decode("utf-8"))
        except Exception:
            self.send_json(400, {"error": "请求不是有效 JSON"})
            return
        if not isinstance(payload, dict):
            self.send_json(400, {"error": "请求格式应为 JSON 对象"})
            return

        texts = payload.get("texts")
        if texts is None:
            single = payload.get("text", payload.get("q"))
            if isinstance(single, str):
                texts = [single]
        if not isinstance(texts, list) or not (1 <= len(texts) <= 32) or any(not isinstance(t, str) for t in texts):
            self.send_json(400, {"error": "texts 必须是 1 到 32 个字符串组成的数组"})
            return
        if any(len(t) > 8000 for t in texts):
            self.send_json(400, {"error": "单段文本超过 8000 字符上限"})
            return

        source = str(payload.get("source") or "en").lower()
        target = str(payload.get("target") or "zh").lower()
        if source not in ("en", "auto", "") or target not in ("zh", "zh-cn", "zh-hans"):
            self.send_json(400, {"error": "本机轻量离线包仅支持英文到简体中文（en → zh）"})
            return

        results = []
        try:
            with self.server.infer_lock:
                for text in texts:
                    body = text.strip()
                    results.append(self.server.translation.translate(body) if body else "")
        except Exception as exc:
            print(traceback.format_exc())
            self.send_json(500, {"error": f"本机翻译失败：{exc}"})
            return

        resp = {"translations": results, "count": len(results)}
        if len(results) == 1:
            resp["result"] = results[0]
        self.send_json(200, resp)


def main():
    parser = argparse.ArgumentParser(description="KCT 本机离线翻译小服务（只监听 127.0.0.1）")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=17895)
    parser.add_argument("--threads", type=int, default=8)
    args = parser.parse_args()

    if args.host not in ("127.0.0.1", "::1", "localhost"):
        raise SystemExit("安全限制：本服务只允许绑定本机回环地址（127.0.0.1）。")
    if already_running(args.port):
        print(f"端口 {args.port} 上已有离线翻译服务在运行，本次启动请求直接退出。")
        return

    print(f"[{time.strftime('%Y-%m-%d %H:%M:%S')}] 正在加载 Argos 离线模型…")
    t0 = time.time()
    translation, model_pkg = load_translator(args.threads)
    print(f"模型加载与预热完成，用时 {time.time() - t0:.2f}s（包：{model_pkg.package_path.name}）")

    server = OfflineHTTPServer((args.host, args.port), Handler)
    server.translation = translation
    server.infer_lock = threading.Lock()
    server.package_label = model_pkg.package_path.name

    PID_FILE.write_text(str(os.getpid()), encoding="utf-8")
    print(f"服务已启动：http://{args.host}:{args.port} pid={os.getpid()}")
    try:
        server.serve_forever(poll_interval=0.5)
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
        try:
            if PID_FILE.exists() and PID_FILE.read_text(encoding="utf-8").strip() == str(os.getpid()):
                PID_FILE.unlink()
        except OSError:
            pass


if __name__ == "__main__":
    main()
