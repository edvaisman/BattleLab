"""Rebuild Neon's exact offline formation hook in a NEW disposable worktree."""
from hashlib import sha256
from pathlib import Path
from subprocess import check_output, run
import argparse

ORIGINAL = '92af4c919619995e12a60cd36a5ee0109b058eb702ced7253d91d6b4ccc52327'
BRIDGE = '3a860dd8ba2428e2d7173afdac3c4cbc25519b92c5e46563a52a70aa253bf5be'
BRAIN = '27245cb503bfb17ef51076ffd04f6d3ec5f060d2e07e2612f241e83962bc2b53'
FIELD = Path('packages/simulation-core/src/v3')
SRC = Path('tools/titan-trial/bridge')


def require(data, pin):
    if sha256(data).hexdigest() != pin:
        raise ValueError(f'Wrong input, expected {pin}')
    return data


def generate(root):
    base = require((root/FIELD/'tactics.ts').read_bytes(), ORIGINAL)
    extra = (root/SRC/'insertions.txt').read_bytes().splitlines(keepends=True)
    lines = base.splitlines(keepends=True)
    # This drop only added three spans. Preserve the original bytes exactly.
    result = lines[:21]+extra[:10]+lines[21:250]+extra[10:157]+lines[250:652]+extra[157:]+lines[652:]
    return require(b''.join(result), BRIDGE), require((root/SRC/'unitBrain.ts.in').read_bytes(), BRAIN)


def prepare(path):
    if path.exists() or path.is_symlink():
        raise ValueError('Pick a new worktree outside this checkout')
    root = Path(check_output(['git','rev-parse','--show-toplevel'],text=True).strip()).resolve()
    target = path.resolve()
    if root in target.parents or Path.cwd().resolve() != root:
        raise ValueError('Run from the repository root and specify a sibling path')
    run(['git','worktree','add','--detach',str(target),'HEAD'],check=True)
    tactics, brain = generate(target)
    (target/FIELD/'unitBrain.ts').open('xb').write(brain)
    (target/FIELD/'tactics.ts').write_bytes(tactics)
    print('Isolated offline experiment only',target)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('target',type=Path)
    prepare(parser.parse_args().target)
