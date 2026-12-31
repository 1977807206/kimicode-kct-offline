#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""把本仓库 plugin/ 目录通过本机 KimiCode+ 核心接口安装并启用为「思考翻译离线版」。

运行前提：KimiCode+ 正在运行（存在 %APPDATA%\\EnhancedKimiDesktop\\runtime.json）。
会停用官方 kimicode-plus.kct 以避免思考区重复挂载。
"""
import json
import urllib.request
from pathlib import Path

PLUGIN_ROOT = Path(__file__).resolve().parent.parent / "plugin"


def main():
    rt_path = Path.home() / "AppData" / "Roaming" / "EnhancedKimiDesktop" / "runtime.json"
    if not rt_path.is_file():
        raise SystemExit(f"未找到 {rt_path}，请先运行一次 KimiCode+。")
    rt = json.loads(rt_path.read_text(encoding="utf-8"))
    base = rt["url"].rstrip("/") + "/enhance/v1"
    tok = rt["pairingToken"]

    def call(method, path, body):
        data = json.dumps(body, ensure_ascii=False).encode("utf-8")
        req = urllib.request.Request(base + path, data=data, method=method, headers={
            "Authorization": "Bearer " + tok,
            "X-Enhanced-Token": tok,
            "Content-Type": "application/json; charset=utf-8",
        })
        with urllib.request.urlopen(req, timeout=60) as r:
            raw = r.read().decode("utf-8")
            return json.loads(raw) if raw else {}

    pv = call("POST", "/plugins/preview", {"root": str(PLUGIN_ROOT)})
    if pv.get("compatible") is False:
        raise SystemExit("插件与当前宿主不兼容")
    call("POST", "/plugins/install", {
        "root": str(PLUGIN_ROOT),
        "packageDigest": pv["packageDigest"],
        "capabilities": pv["capabilities"],
        "confirmPrivileged": True,
    })
    try:
        call("POST", "/plugins/kimicode-plus.kct/disable", {})
    except Exception as exc:
        print("官方思考翻译停用跳过（可能未安装或已停用）：", exc)
    enabled = call("POST", f"/plugins/{pv['id']}/enable", {})
    print(f"已安装并启用：{enabled['id']} {enabled['version']} state={enabled['state']}")


if __name__ == "__main__":
    main()
