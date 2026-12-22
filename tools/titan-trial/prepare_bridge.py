"""Rebuild Neon's exact offline formation hook in a NEW disposable worktree."""
from hashlib import sha256
from pathlib import Path
from subprocess import check_output, run
import argparse

ORIGINAL = '92af4c919619995e12a60cd36a5ee0109b058eb702ced7253d91d6b4ccc52327'
BRIDGE = '3a860dd8ba2428e2d7173afdac3c4cbc25519b92c5e46563a52a70aa253bf5be'
BRAIN = '27245cb503bfb17ef51076ffd04f6d3ec5f060d2e07e2612f241e83962bc2b53'
ORIGINAL_STATE = '8ff4c54630489fb255ad17aae054edb43dbf3ab71bde529a04fa186bb6060f25'
RECURRENT_BRIDGE = 'e8b6d5d55fbab244ec47dbd1a78a53062521070cacafab33c917b9f4d006d4b4'
RECURRENT_BRAIN = 'c1bc0900aeeaf23f0a1400c83a23665702629b7639fadb008875b5178ccf6bb9'
RECURRENT_STATE = '491354e6d152238b49d675105d992700da0e74df170d91690ffb1d899743f2ea'
FIELD = Path('packages/simulation-core/src/v3')
SRC = Path('tools/titan-trial/bridge')


def require(data, pin):
    if sha256(data).hexdigest() != pin:
        raise ValueError(f'Wrong input, expected {pin}')
    return data


def generate(root, recurrent=False):
    base = require((root/FIELD/'tactics.ts').read_bytes(), ORIGINAL)
    extra = (root/SRC/('recurrent.txt' if recurrent else 'insertions.txt')).read_bytes().splitlines(keepends=True)
    original = require((root/FIELD/'fieldState.ts').read_bytes(), ORIGINAL_STATE)
    state = original
    if recurrent:
        parts = original.splitlines(keepends=True)
        state = require(b''.join(parts[:67]+extra[159:]+parts[67:]), RECURRENT_STATE)
        extra = extra[:159]
    lines = base.splitlines(keepends=True)
    # This drop only added three spans. Preserve the original bytes exactly.
    result = lines[:21]+extra[:10]+lines[21:250]+extra[10:157]+lines[250:652]+extra[157:]+lines[652:]
    name = 'unitBrainV2.ts' if recurrent else 'unitBrain.ts'
    source = require((root/SRC/(name+'.in')).read_bytes(), RECURRENT_BRAIN if recurrent else BRAIN)
    hook = require(b''.join(result), RECURRENT_BRIDGE if recurrent else BRIDGE)
    # The local signal is undefined in the absence of a mounted contact.
    # This is a type-only correction. JS already uses a truthiness test.
    if source.count(b'  mounted: boolean;') != 1:
        raise ValueError('Unexpected mounted contact declaration')
    return hook, state, name, source.replace(b'  mounted: boolean;', b'  mounted: boolean | undefined;')


def prepare(path, recurrent):
    if path.exists() or path.is_symlink():
        raise ValueError('Pick a new worktree outside this checkout')
    root = Path(check_output(['git','rev-parse','--show-toplevel'],text=True).strip()).resolve()
    target = path.resolve()
    if root in target.parents or Path.cwd().resolve() != root:
        raise ValueError('Run from the repository root and specify a sibling path')
    run(['git','worktree','add','--detach',str(target),'HEAD'],check=True)
    tactics, state, name, brain = generate(target, recurrent)
    (target/FIELD/name).open('xb').write(brain)
    if recurrent:
        (target/FIELD/'fieldState.ts').write_bytes(state)
    (target/FIELD/'tactics.ts').write_bytes(tactics)
    print('Isolated offline experiment only',target)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('target',type=Path)
    parser.add_argument('--recurrent',action='store_true')
    args = parser.parse_args()
    prepare(args.target, args.recurrent)
