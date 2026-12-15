import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { arena, type Recipe } from './arena.js';
import { layout, paradeSeed } from './parade.js';
import { passageLayout } from './passage.js';
import { filesIn, fingerprints } from './fingerprints.js';

const root = fileURLToPath(new URL('./recoil/', import.meta.url));
export const version = '2026.09.03';

function checked(cmd: string, args: string[], cwd: string, timeout = 90000) {
  const result = spawnSync(cmd, args, {
    cwd,
    timeout,
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
    killSignal: 'SIGKILL',
  });
  const log = [result.stdout, result.stderr].filter(Boolean).join('\n');
  if (result.error || result.status !== 0)
    throw Error(
      [
        result.error?.message,
        cmd + ' returned ' + result.status,
        ...log
          .split('\n')
          .filter((l) => /error:|fatal:|stack traceback|\.lua:\d+/i.test(l))
          .filter((l) => !l.includes('IsPathOnSpinningDisk'))
          .slice(0, 12),
        log.slice(-350),
      ].join('\n'),
    );
  return log;
}

// Only used on the typed, regenerated arena. No user-provided Lua or strings.
function literal(data: unknown): string {
  if (Array.isArray(data)) return '{' + data.map(literal).join(',') + '}';
  if (data && typeof data === 'object') {
    return (
      '{' +
      Object.entries(data)
        .map(([key, value]) => '[' + literal(key) + ']=' + literal(value))
        .join(',') +
      '}'
    );
  }
  if (
    typeof data === 'boolean' ||
    Number.isSafeInteger(data) ||
    (typeof data === 'string' && /^[a-zA-Z0-9]+$/.test(data))
  )
    return JSON.stringify(data);
  throw Error('Unknown value in generated court');
}

// One isolated data root and private write directory per session. Reuse only
// navigation cache between runs. Game state starts in a fresh engine process.
interface Options {
  interactive?: boolean;
  renderCheck?: boolean;
  capture?: string;
  wide?: boolean;
  fixedPose?: boolean;
  monitor?: boolean;
  refresh?: boolean;
}
export function nativeSession(engine: string, options: Options = {}) {
  const { interactive = false, renderCheck = false, capture, wide = false, fixedPose = false } = options;
  if ((wide && fixedPose) || ((wide || fixedPose) && interactive))
    throw Error('Use one headless scale fixture');
  if (options.monitor && !wide) throw Error('Passage monitoring requires the large layout');
  if (options.refresh && (!wide || options.monitor)) throw Error('Use a separate wide refresh trial');
  if (renderCheck && !interactive) throw Error('Rendering requires the graphical build');
  if (capture !== undefined && (!renderCheck || !capture))
    throw Error('Use --capture <dir> with --render-check');
  const base = resolve(engine);
  const binary = join(base, interactive ? 'spring' : 'spring-headless');
  const banner = checked(join(base, 'spring-headless'), ['--version'], base);
  if (!banner.includes('spring-headless version ' + version + ' '))
    throw Error('Expected Recoil ' + version + ', got ' + banner);
  const compiler = join(root, 'compiler');
  const tstl = join(compiler, 'node_modules/typescript-to-lua/dist/tstl.js');
  if (!existsSync(tstl)) throw Error('Run npm ci --ignore-scripts in ' + compiler);
  const dir = mkdtempSync(join(tmpdir(), 'battlelab-court-'));
  const close = () => rmSync(dir, { recursive: true, force: true });
  const writable = join(dir, 'run'),
    game = join(dir, 'games/court.sdd');
  const launch = join(writable, 'start.txt'),
    config = join(writable, 'court.cfg');
  try {
    mkdirSync(writable);
    for (const path of ['base', 'fonts']) cpSync(join(base, path), join(dir, path), { recursive: true });
    cpSync(join(root, 'game'), game, { recursive: true });
    cpSync(join(compiler, 'node_modules/typescript-to-lua/LICENSE'), join(game, 'LICENSE.tstl'));
    cpSync(join(root, '../../../LICENSE'), join(game, 'LICENSE'));
    checked(process.execPath, [tstl, '--project', 'tsconfig.json', '--outDir', game], compiler);
    if (fixedPose) writeFileSync(join(game, 'fixed-pose.lua'), 'return true\n');
    if (wide) writeFileSync(join(game, 'wide.lua'), 'return true\n');
    if (options.monitor) cpSync(join(root, 'monitor.lua'), join(game, 'monitor.lua'));
    if (options.refresh) writeFileSync(join(game, 'refresh.lua'), 'return true\n');
    checked('python3', [join(root, 'art.py'), dir, ...(wide ? ['--wide'] : [])], dir);
  } catch (e) {
    close();
    throw e;
  }
  const template = readFileSync(join(root, 'start.txt'), 'utf8');
  return {
    close,
    // Audit reproducible build outputs before the first trial adds its recipe.
    stagedFiles() {
      return fingerprints(dir, filesIn(dir, ['games', 'maps']));
    },
    run(input: Recipe, delay = 1, translation?: number) {
      if (!Number.isInteger(delay) || delay < 0 || delay > 6) throw Error('Unsupported gate delay');
      const spec = arena(input);
      if ((wide || fixedPose) && translation === undefined) throw Error('Choose a scale');
      if (wide && (spec.mode === 'gate' || delay !== 1)) throw Error('Unsupported passage setup');
      if (translation !== undefined && (interactive || spec.seed !== paradeSeed))
        throw Error('The scale fixture uses a fixed seed and the headless runtime');
      // Recoil stores Lua numbers at single precision. Preserve the exact ID
      // as text. The native start script gets the integer, and the TypeScript
      // manifest has already used its full 31 bits to place each group.
      const data =
        'return ' +
        literal({
          game: { ...spec, seed: String(spec.seed) },
          trace: !interactive,
          delay,
          renderCheck,
          capture: capture !== undefined,
          ...(translation === undefined
            ? {}
            : wide
              ? {
                  passage: passageLayout(
                    translation,
                    spec.mode === 'open' || spec.mode === 'sealed' ? spec.mode : 'timed',
                  ),
                }
              : { parade: layout(translation) }),
        });
      writeFileSync(join(game, 'courtdata.lua'), data);
      let script = template.replace('FixedRNGSeed=7', 'FixedRNGSeed=' + spec.seed);
      if (translation !== undefined) script = script.replace('IsHost=1;', 'IsHost=1;\n MaxUnits=6000;');
      if (interactive)
        script = script
          .replace('Spectator=0', 'Spectator=1')
          .replace('AllyTeam=0;', 'AllyTeam=0;\n  LuaAI=Court idle;');
      writeFileSync(launch, script);
      writeFileSync(
        config,
        [
          'Sound = 0',
          'LuaUI = 1',
          'LuaSocketEnabled = 0',
          'WorkerThreadCount = 1',
          ...(interactive
            ? ['Fullscreen = 0', 'XResolutionWindowed = 1120', 'YResolutionWindowed = 720']
            : ['Headless = 1']),
          '',
        ].join('\n'),
      );
      const start = performance.now();
      const log = checked(
        binary,
        [
          '--isolation',
          '--isolation-dir',
          dir,
          '--write-dir',
          writable,
          '--config',
          config,
          '--only-local',
          launch,
        ],
        base,
        wide ? 2400000 : translation !== undefined ? 300000 : renderCheck ? 120000 : interactive ? 0 : 60000,
      );
      const ms = Math.round(performance.now() - start);
      const lines = log.split('\n');
      const issues = lines.filter((l) => /Error:|Fatal:|Warning:/.test(l));
      const unexpected = issues.filter(
        (l) =>
          !l.includes('[IsPathOnSpinningDisk]') &&
          !(!interactive && l.includes('Could not finalize groundFX texture atlas.')),
      );
      if (unexpected.length) throw Error(unexpected.slice(0, 10).join('\n'));
      if (renderCheck) {
        const marker = lines.find((l) => l.includes('BLVIEW DRAWN'));
        if (!marker)
          throw Error(
            'Missing graphical result. ' +
              (lines.find((l) => l.includes('BLVIEW INCOMPLETE')) ?? log.slice(-800)),
          );
        console.log(marker);
        if (capture) {
          mkdirSync(capture, { recursive: true });
          for (const name of ['overview', 'gate', 'court']) {
            const shot = readFileSync(join(writable, name + '.png'));
            if (shot.length < 10000 || shot.readUInt32BE(0) !== 0x89504e47)
              throw Error('Empty capture ' + name);
            writeFileSync(join(capture, name + '.png'), shot, { flag: 'wx' });
            console.log(name, shot.readUInt32BE(16), shot.readUInt32BE(20), shot.length);
          }
        }
      }
      return {
        ms,
        trace: lines.filter((l) => l.includes('] BLAB ')).map((l) => l.slice(l.indexOf('] BLAB ') + 7)),
        warningCount: issues.length,
        atlas: issues.some((l) => l.includes('groundFX')),
        log,
      };
    },
  };
}
