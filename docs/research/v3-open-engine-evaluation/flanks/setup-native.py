"""Install no system packages: unpack official Debian dev files into this scratch tree.

Only needed to build the unchanged default-feature FLANKS executable on this host.
TLS uses the runtime's trusted CA bundle through Python's default SSL context.
"""
import concurrent.futures
import hashlib
import json
from pathlib import Path
import subprocess
import urllib.request

ROOT = Path(__file__).resolve().parent
NATIVE = ROOT / "native"
PACKAGES = [
    "w/wayland/libwayland-dev_1.23.1-3_amd64.deb",
    "a/alsa-lib/libasound2-dev_1.2.14-1+deb13u1_amd64.deb",
    "s/systemd/libudev-dev_257.13-1~deb13u1_amd64.deb",
    "libx/libxkbcommon/libxkbcommon-dev_1.7.0-2_amd64.deb",
    "libf/libffi/libffi-dev_3.4.8-2_amd64.deb",
]

def download(path):
    url = "https://deb.debian.org/debian/pool/main/" + path
    archive = ROOT / "native-debs" / Path(path).name
    archive.parent.mkdir(parents=True, exist_ok=True)
    data = archive.read_bytes() if archive.exists() else urllib.request.urlopen(url, timeout=40).read()
    if not archive.exists():
        archive.write_bytes(data)
    return {"url": url, "archive": str(archive), "sha256": hashlib.sha256(data).hexdigest(), "bytes": len(data)}

with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
    records = list(pool.map(download, PACKAGES))
for record in records:
    subprocess.run(["dpkg-deb", "-x", record["archive"], str(NATIVE)], check=True)

# Debian development packages supply the unversioned linker names, and the
# already-installed runtime libraries supply their targets. Keep every new file
# inside this scratch tree. Do not change any global include/linker directory.
links = []
for file in (NATIVE / "usr/lib/x86_64-linux-gnu").glob("*.so"):
    if not file.is_symlink() or file.exists():
        continue
    target = file.readlink()
    system_target = Path("/usr/lib/x86_64-linux-gnu") / target.name
    if not system_target.exists():
        raise RuntimeError(f"No installed runtime for {file}: {system_target}")
    file.unlink()
    file.symlink_to(system_target)
    links.append({"link": str(file), "target": str(system_target)})

result = {"packages": records, "runtime_links": links, "native_root": str(NATIVE)}
(ROOT / "native-setup-result.json").write_text(json.dumps(result, indent=2) + "\n")
print(json.dumps(result, indent=2))
