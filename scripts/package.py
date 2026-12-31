#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""生成 Release 安装包到 .release/ 目录（zip 根目录直接放文件，不含外层文件夹）。"""
import json
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / ".release"

PLUGIN_FILES = ["plugin.json", "renderer.js", "settings.js", "LICENSE", "NOTICE.md"]
SERVICE_FILES = [
    "kct_offline_service.py",
    "start-service.vbs",
    "install-service.ps1",
    "install-autostart.ps1",
    "stop-service.ps1",
    "uninstall-autostart.ps1",
]


def main():
    OUT.mkdir(exist_ok=True)
    version = json.loads((ROOT / "plugin" / "plugin.json").read_text(encoding="utf-8"))["version"]
    targets = [
        (OUT / f"kimicode-kct-offline-{version}.zip", ROOT / "plugin", PLUGIN_FILES),
        (OUT / f"kct-offline-service-{version}.zip", ROOT / "service", SERVICE_FILES),
    ]
    for zpath, folder, names in targets:
        with zipfile.ZipFile(zpath, "w", zipfile.ZIP_DEFLATED) as z:
            for name in names:
                src = folder / name
                if not src.is_file():
                    raise SystemExit(f"缺少打包文件: {src}")
                z.write(src, arcname=name)
        with zipfile.ZipFile(zpath) as z:
            assert z.namelist() == names, (zpath, z.namelist())
            assert z.testzip() is None
        print(f"{zpath.name} · {zpath.stat().st_size} bytes · {len(names)} files")


if __name__ == "__main__":
    main()
