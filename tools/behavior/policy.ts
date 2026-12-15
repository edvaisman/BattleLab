// Shared rulebook. Runs in TypeScript and, via the isolated compiler, in synced
// Recoil Lua. No engine APIs, wall clock, random calls or global match state.
// 5 observations/s, integer tenths of a game unit, zero-based actor IDs.
export type Mode = 'intact' | 'gate' | 'open' | 'sealed';
type Role = 'guard' | 'light' | 'relay';
export interface Wall {
  x: number;
  z: number;
  w: number;
  d: number;
}
export interface Actor {
  group: number;
  side: number;
  x: number;
  z: number;
  dx: number;
  dz: number;
}
export interface Group {
  side: number;
  role: Role;
  start: number;
  size: number;
  homeX: number;
  homeZ: number;
  goalX: number;
  goalZ: number;
  interrupted: boolean;
}
export interface Match {
  version: number;
  seed: number;
  mode: Mode;
  mirror: boolean;
  protection: boolean;
  interrupt: boolean;
  actors: Actor[];
  groups: Group[];
  walls: Wall[];
  duration: number;
  unlock: number;
}
export interface Pose {
  x: number;
  z: number;
  fx: number;
  fz: number;
  // Native visibility to the *other* team. The policy also requires a
  // current, unoccluded observer. Knowing a hidden coordinate is forbidden.
  seen: boolean;
}
export interface Signal {
  tick: number;
  kind: string;
  who: number;
  other: number;
}
type Order = 'start' | 'advance' | 'wait' | 'recall' | 'refill' | 'return' | 'remember' | 'contest';
export interface Intent {
  kind: Order;
  x: number;
  z: number;
  since: number;
  until: number;
}
interface Player {
  ready: number;
  dim: number;
  ward: boolean;
  charges: number;
  flash: number;
  known: boolean;
  lastX: number;
  lastZ: number;
  seenAt: number;
}
interface Light {
  source: number;
  x: number;
  z: number;
  toX: number;
  toZ: number;
}
export interface State {
  tick: number;
  victor: number;
  score: number[];
  presence: number[];
  events: Signal[];
  players: Player[];
  intents: Intent[];
  lights: Light[];
  previous: Pose[];
}

export function start(s: Match): State {
  const state: State = {
    tick: -1,
    victor: -1,
    score: [0, 0],
    presence: [0, 0],
    events: [],
    players: [],
    intents: [],
    lights: [],
    previous: [],
  };
  for (const a of s.actors) {
    state.players.push({
      ready: 0,
      dim: 0,
      ward: false,
      charges: 2,
      flash: 0,
      known: false,
      lastX: 0,
      lastZ: 0,
      seenAt: -1,
    });
    state.previous.push({ x: a.x, z: a.z, fx: 0, fz: a.side === 0 ? -100 : 100, seen: false });
  }
  for (const g of s.groups) state.intents.push({ kind: 'start', x: g.homeX, z: g.homeZ, since: 0, until: 0 });
  return state;
}
function signal(st: State, kind: string, who: number, other: number) {
  st.events.push({ tick: st.tick, kind, who, other });
}
function sq(x: number, z: number) {
  return x * x + z * z;
}
function dist(a: Pose, b: Pose) {
  return sq(a.x - b.x, a.z - b.z);
}
function changesSide(a: number, b: number, plane: number) {
  return a < plane !== b < plane;
}

// The actors are confined to the front of the courtyard. A native building
// blocks movement but need not block engine LOS, so apply the same aperture
// mask on both sides of the wall. Include the two faces of its thickness.
export function clear(s: Match, tick: number, x: number, z: number, tx: number, tz: number) {
  if (z === tz || s.mode === 'open') return true;
  for (let p = -200; p <= -160; p += 20) {
    if (changesSide(z, tz, p)) {
      if (tick < s.unlock) return false;
      if (Math.abs(x * (tz - z) + (tx - x) * (p - z)) > 120 * Math.abs(tz - z)) return false;
    }
  }
  return true;
}

// A tag travels from its origin to the last observed point during one sample.
// Use the entry time into the moving target disc. Looking only at the two end
// points misses intervening pieces. Units in this arcade rule have no mass.
export function crossing(x: number, z: number, dx: number, dz: number, r: number) {
  const c = sq(x, z) - r * r;
  if (c <= 0) return 0;
  const a = sq(dx, dz),
    b = x * dx + z * dz;
  // Avoid subtracting two large squares near tangency. Native Lua float
  // precision is sufficient for the reduced discriminant on this arena.
  const cross = x * dz - z * dx;
  const disc = a * r * r - cross * cross;
  if (a === 0 || b >= 0 || disc < 0) return 2;
  const first = (-b - Math.sqrt(disc)) / a;
  return first > 1 ? 2 : first;
}

function darken(st: State, who: number, other: number) {
  const p = st.players[other];
  p.dim = Math.max(p.dim, st.tick + 16);
  signal(st, 'dim', who, other);
}

// Resolve the entire previous sample's lights before any new decisions.
// A ward is whatever pose was active at departure, never a future selection.
function resolve(s: Match, st: State, poses: Pose[]) {
  for (const l of st.lights) {
    let at = 2,
      target = -1;
    for (let j = 0; j < s.actors.length; j++) {
      if (s.actors[j].side !== s.actors[l.source].side) {
        const p = st.previous[j],
          q = poses[j];
        const t = crossing(l.x - p.x, l.z - p.z, l.toX - l.x - q.x + p.x, l.toZ - l.z - q.z + p.z, 12);
        if (t < at) {
          target = j;
          at = t;
        }
      }
    }
    if (target < 0) signal(st, 'miss', l.source, -1);
    else {
      const p = st.previous[target];
      if (st.players[target].ward && (l.x - p.x) * p.fx + (l.z - p.z) * p.fz > 0)
        signal(st, 'block', target, l.source);
      else darken(st, l.source, target);
    }
  }
  st.lights = [];
}

// Only this function can copy an opponent position to the team's last-seen
// record. Knowledge expires after three seconds, even if no replacement appears.
function observe(s: Match, st: State, poses: Pose[]) {
  for (let i = 0; i < poses.length; i++) {
    const o = poses[i],
      p = st.players[i];
    let visible = false;
    if (o.seen) {
      for (let j = 0; j < poses.length && !visible; j++) {
        const a = poses[j];
        visible =
          s.actors[i].side !== s.actors[j].side &&
          dist(o, a) <= 320 * 320 &&
          clear(s, st.tick, a.x, a.z, o.x, o.z);
      }
    }
    if (visible) {
      if (!p.known) signal(st, p.seenAt < 0 ? 'seen' : 'regain', i, -1);
      p.lastX = o.x;
      p.lastZ = o.z;
      p.seenAt = st.tick;
    } else if (p.known) signal(st, 'lost', i, -1);
    if (!visible && p.seenAt >= 0 && st.tick - p.seenAt === 15) {
      p.lastX = 0;
      p.lastZ = 0;
      signal(st, 'expire', i, -1);
    }
    p.known = visible;
  }
}

function nearest(s: Match, st: State, i: number, o: Pose, range: number) {
  let best = -1,
    d = range * range + 1;
  for (let j = 0; j < st.players.length; j++) {
    const p = st.players[j];
    if (p.known && s.actors[i].side !== s.actors[j].side) {
      const v = sq(o.x - p.lastX, o.z - p.lastZ);
      if (v < d && clear(s, st.tick, o.x, o.z, p.lastX, p.lastZ)) {
        best = j;
        d = v;
      }
    }
  }
  return best;
}

function act(s: Match, st: State, poses: Pose[]) {
  const tags: number[] = [];
  for (let i = 0; i < poses.length; i++) {
    const a = s.actors[i],
      p = st.players[i],
      o = poses[i],
      role = s.groups[a.group].role;
    const live = p.dim <= st.tick;
    const enemy = nearest(s, st, i, o, role === 'light' ? 260 : role === 'guard' ? 280 : 42);
    const ward = s.protection && live && role === 'guard' && enemy >= 0;
    if (ward && !p.ward) signal(st, 'ward', i, -1);
    p.ward = ward;
    if (live && p.ready <= st.tick && enemy >= 0) {
      const b = st.players[enemy];
      if (role === 'light' && p.charges > 0) {
        p.charges--;
        p.ready = st.tick + 9;
        p.flash = st.tick + 3;
        st.lights.push({ source: i, x: o.x, z: o.z, toX: b.lastX, toZ: b.lastZ });
        signal(st, 'light', i, enemy);
        if (p.charges === 0) signal(st, 'empty', i, -1);
      } else if (
        role !== 'light' &&
        sq(o.x - b.lastX, o.z - b.lastZ) <= (role === 'relay' ? 42 * 42 : 32 * 32)
      ) {
        p.ready = st.tick + (role === 'relay' ? 24 : 17);
        p.flash = st.tick + 3;
        tags.push(i, enemy);
      }
    }
  }
  // Simultaneous contacts prevent first-listed actors silencing the other side.
  for (let j = 0; j < tags.length; j += 2) darken(st, tags[j], tags[j + 1]);
}

function setOrder(st: State, k: number, kind: Order, x: number, z: number) {
  const order = st.intents[k];
  if (order.kind !== kind) {
    order.kind = kind;
    order.since = st.tick;
    order.until = 0;
    signal(st, kind, k, -1);
  }
  order.x = x;
  order.z = z;
}

// Review every 200 ms. Each order owns exactly one group's next destination.
// Wall timing and the short recall are scenario inputs. Emptying, recovery,
// the relay turn, protection and tag availability depend on observations.
function orders(s: Match, st: State, poses: Pose[]) {
  for (let k = 0; k < s.groups.length; k++) {
    const g = s.groups[k],
      intent = st.intents[k],
      t = st.tick;
    const sign = g.side === 0 ? 1 : -1;
    let empty = 0,
      contact = false,
      near = 0;
    for (let i = g.start; i < g.start + g.size; i++) {
      const p = st.players[i],
        o = poses[i];
      if (p.charges === 0) empty++;
      if (p.flash > t) contact = true;
      if (sq(o.x - g.homeX, o.z - g.homeZ) < 10000) near++;
    }
    if (g.interrupted && t >= 15 && t < 35) {
      setOrder(st, k, 'recall', g.homeX, g.homeZ);
    } else if (g.role === 'light' && (intent.kind === 'refill' || empty >= (g.size * 2) / 3)) {
      setOrder(st, k, 'refill', g.homeX, g.homeZ);
      if (near < (g.size * 2) / 3) intent.until = 0;
      if (near >= (g.size * 2) / 3 && intent.until === 0) intent.until = t + 10;
      if (intent.until > 0 && t >= intent.until && near >= (g.size * 2) / 3) {
        for (let i = g.start; i < g.start + g.size; i++) st.players[i].charges = 2;
        signal(st, 'restored', k, -1);
        setOrder(st, k, 'advance', g.goalX, g.goalZ);
      }
    } else if (g.role === 'relay' && (contact || (intent.kind === 'return' && t - intent.since < 24))) {
      setOrder(st, k, 'return', g.goalX * 2, g.goalZ + sign * 210);
    } else if (t < s.unlock && g.side === 0 && s.mode !== 'sealed') {
      // Separate the two ranks so the initial queue requests no overlapping slots.
      setOrder(st, k, 'wait', g.goalX, g.role === 'guard' ? -100 : -30);
    } else {
      let current = false,
        remembered = -1,
        latest = -1;
      for (let i = 0; i < st.players.length; i++) {
        const c = st.players[i];
        // Relays mark the opposing lantern team. Its last reported location
        // can remain useful briefly, even when a different group is visible.
        if (
          s.actors[i].side !== g.side &&
          (g.role !== 'relay' || s.groups[s.actors[i].group].role === 'light')
        ) {
          if (c.known) current = true;
          if (!c.known && c.seenAt >= 0 && t - c.seenAt < 15 && c.seenAt > latest) {
            remembered = i;
            latest = c.seenAt;
          }
        }
      }
      if (!current && remembered >= 0 && g.role === 'relay') {
        const c = st.players[remembered];
        setOrder(st, k, 'remember', c.lastX, c.lastZ);
      } else setOrder(st, k, current ? 'contest' : 'advance', g.goalX, g.goalZ);
    }
  }
}

// Equal-time contest. Scoring unlocks at 20 seconds. An actor inside the gold
// circle counts for one except during a tag timeout. First to twelve seconds
// of majority, or the higher score at the 80-second horn. Ties are draws.
function score(s: Match, st: State, poses: Pose[]) {
  const totals = [0, 0];
  for (let i = 0; i < poses.length; i++) {
    const p = poses[i];
    if (st.players[i].dim <= st.tick && sq(p.x, p.z + 540) <= 160 * 160) totals[s.actors[i].side]++;
  }
  st.presence = totals;
  if (st.tick > 100 && totals[0] !== totals[1]) st.score[totals[0] > totals[1] ? 0 : 1]++;
  if (st.tick >= s.duration || st.score[0] === 60 || st.score[1] === 60) {
    st.victor = st.score[0] === st.score[1] ? 2 : st.score[0] > st.score[1] ? 0 : 1;
    signal(st, 'end', st.victor, -1);
  }
}

export function observeFrame(s: Match, st: State, poses: Pose[]) {
  st.tick++;
  st.events = [];
  if (st.tick === s.unlock && s.unlock > 0) signal(st, 'unlocked', -1, -1);
  resolve(s, st, poses);
  observe(s, st, poses);
  act(s, st, poses);
  orders(s, st, poses);
  score(s, st, poses);
  st.previous = poses;
}
