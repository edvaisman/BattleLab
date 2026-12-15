# SPDX-License-Identifier: MIT
"""Stage the unmodified Linux x86_64 Recoil release outside the product tree."""
import argparse
import hashlib
import platform
import shutil
import subprocess
from pathlib import Path
from tempfile import TemporaryDirectory

VERSION = '2026.09.03'
URL = ('https://github.com/beyond-all-reason/RecoilEngine/releases/download/'
       f'{VERSION}/recoil_{VERSION}_amd64-linux.7z')
SHA256 = 'f4323cce98b522047f38019974ac4d6ee57df4c8ed1ef3a406f7b8a99813a205'


def setup():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--archive', type=Path, help='Use an existing .7z instead of downloading')
    parser.add_argument('--out', type=Path, default=Path(f'test-results/recoil-{VERSION}'))
    args = parser.parse_args()
    if platform.system() != 'Linux' or platform.machine() != 'x86_64':
        parser.error('The verified native build requires x86_64 Linux')
    dest = args.out.absolute()
    if dest.exists() or dest.is_symlink():
        parser.error('Choose a new output directory. Existing installations are preserved.')
    dest.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=dest.parent) as name:
        work = Path(name)
        archive = work / 'recoil.7z'
        if args.archive:
            shutil.copyfile(args.archive, archive)
        else:
            subprocess.run([
                'curl', '--proto', '=https', '--proto-redir', '=https', '-fsSL',
                '--retry', '2', '--max-time', '180', '-o', str(archive), URL,
            ], check=True)
        if hashlib.sha256(archive.read_bytes()).hexdigest() != SHA256:
            parser.error('Recoil SHA-256 mismatch. The archive has not been extracted.')
        out = work / 'engine'
        out.mkdir()
        tool = shutil.which('7zz') or shutil.which('7z')
        if tool:
            command = [tool, 'x', '-bd', str(archive)]
        elif shutil.which('bsdtar'):
            command = ['bsdtar', '-xf', str(archive)]
        else:
            parser.error('Install 7zip or libarchive-tools to extract the verified file')
        subprocess.run(command, cwd=out, check=True)
        for binary in ('spring-headless', 'spring'):
            (out / binary).chmod(0o755)
        for path in ('doc/LICENSE', 'base', 'fonts'):
            if not (out / path).exists():
                parser.error('Incomplete engine archive')
        out.rename(dest)
    print(f'Verified Recoil {VERSION} at {dest}')


if __name__ == '__main__':
    setup()
