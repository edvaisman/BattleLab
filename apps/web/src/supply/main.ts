/** A viewer for recorded engine branches. Only public claims and friendly
 * orders are drawn until the player chooses. The full match is separate. */
import framesURL from '../../../../benchmarks/v3/neon/supply-frames.json?url';
import {
  SUPPLY_PHASES,
  SUPPLY_POSTS,
  supplyPhase,
} from '../../../../packages/scenario-schema/src/supplyLines.js';

type Group = { name: string; id: string; role: string; initial: number; side: 0 | 1 };
type Position = [number, number, number, number, number, number, number, string, string, number];
type Frame = { t: number; p: number[]; z: number[]; r: number[]; g: Position[] };
type Archive = { seed: number; groups: Group[]; paths: Record<string, Frame[]> };
type Choice = {
  unit: number;
  question: string;
  task: string;
  situation: string;
  news: string;
  instruction: string;
  receive: string;
  move: number;
  change: number;
  outcome: string;
  effects: [string, string];
};

const choices: Record<string, Choice> = {
  '2420-1': {
    unit: 18,
    question: 'Should the spears stop?',
    task: 'Break the western link',
    situation:
      'You trail by 23 points. Vermilion holds the west and its depot. The reserve spears are advancing, with 10 of 200 already inside the circle.',
    news: 'At 1:59, word reached you of losses in the west one second earlier. Your next decision comes at 2:01.',
    instruction: 'Brace in the west',
    receive: 'Shorten the advance and screen the spears with mounted archers.',
    move: 2430,
    change: 2703,
    outcome: 'An early halt costs the battle',
    effects: [
      'The western commander orders the spears to brace. At 2:15, 119 of them are inside. Vermilion keeps the west and its supply bonus. Its lead holds.',
      'The spears keep pushing before a later order to brace. At 2:15, 130 are inside. The west slips out of Vermilion’s control, breaking its depot link. Indigo overtakes it.',
    ],
  },
  '1220-1': {
    unit: 10,
    question: 'Push beyond the east post?',
    task: 'Keep the eastern link',
    situation:
      'Your opponent leads by 14 points. Both flanks just became more valuable. Your right spears hold the east and all 200 are inside the circle.',
    news: 'Your north depot and eastern post are connected. Together they earn 3.3 points per second. The center still belongs to Vermilion.',
    instruction: 'Press the east',
    receive: 'Drive the spears forward with the outriders screening them.',
    move: 1225,
    change: 2565,
    outcome: 'Holding back changes the winner',
    effects: [
      'The eastern spears push forward. You keep the east longer at first, but the other side controls enough ground to finish first.',
      'No new order goes east. Your claim there actually lapses first, at 2:08. The rest of the battle changes as well. Indigo leads when time runs out.',
    ],
  },
  '1220-0': {
    unit: 6,
    question: 'Challenge the east post?',
    task: 'Keep pressure on Indigo',
    situation:
      'You lead by 14 points. You hold the west and center. The flanks now pay more and your right outriders are near the edge of Indigo’s eastern post.',
    news: 'Only one of your 95 right outriders is inside the east circle. Indigo controls the post and the north depot.',
    instruction: 'Press the east',
    receive: 'Adjust the mounted screen on the eastern wing.',
    move: 1225,
    change: 1449,
    outcome: 'The order changes the margin',
    effects: [
      'The right outriders change course a quarter of a second later. The west changes hands sooner, but Vermilion recovers to win by 21 points.',
      'The eastern screen keeps its earlier order. The first change in control appears across the field, in the west. Vermilion wins by just six points.',
    ],
  },
  '2420-0': {
    unit: 4,
    question: 'Commit again in the center?',
    task: 'Protect a narrow lead',
    situation:
      'You lead by 23 points. Neither side controls the center, now the most valuable post. Your remaining right archers are already inside it.',
    news: 'Losses in the center were reported at 1:56 and reached you at 1:57. Both armies still have a supply link.',
    instruction: 'Push the center',
    receive: 'Send the center spears forward with the archers covering them.',
    move: 2425,
    change: 2876,
    outcome: 'Doing less extends the lead',
    effects: [
      'The archers shift their cover position and the spears press forward. Vermilion reaches the target with 21 points to spare.',
      'The commander keeps the current positions. At 2:23 Vermilion gains the center while it remains unclaimed in the other battle. The lead grows to 65 points.',
    ],
  },
};
const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const set = (id: string, value: string) => {
  el(id).textContent = value;
};
const fmt = (t: number, detailed = false) => {
  const time = Math.floor(t / 1200) + ':' + String(Math.floor(t / 20) % 60).padStart(2, '0');
  return detailed && t % 20 ? time + ((t % 20) / 20).toFixed(2).slice(1) : time;
};
const color = ['#ff9f86', '#90caff'];
const army = ['Vermilion', 'Indigo'];
const shape = (i: number) => (i === 0 ? '●' : '◆');
const ink = (i: number) => color[i] ?? '#f3dd9c';
const select = el<HTMLSelectElement>('case'),
  unit = el<HTMLSelectElement>('unit'),
  slider = el<HTMLInputElement>('tick');
const method: Record<string, string> = {
  brace: 'Brace',
  push: 'Push',
  anchor: 'Anchor',
  sweep: 'Sweep',
  screen: 'Screen',
  cover: 'Cover',
  rest: 'Rest',
  paired: 'Work in pairs',
};
const intent: Record<string, string> = {
  join: 'advancing',
  guard: 'standing guard',
  contest: 'in contact',
  circle: 'circling',
  relay: 'supporting',
  recover: 'recovering',
  wait: 'waiting',
  hold: 'holding',
  return: 'returning',
  leave: 'leaving',
  commit: 'committed',
  prepare: 'preparing',
  reform: 'reforming',
  rotate: 'rotating',
};
function movie(data: Archive) {
  const normal = data.paths.authored;
  if (data.seed !== 67110000 || normal.at(-1)?.t !== 3474 || Object.keys(choices).some((k) => !data.paths[k]))
    throw Error('Incomplete recordings');
  let key = select.value,
    tick = 2420,
    team = 1,
    which = -1,
    index = 0,
    reel: Frame[] = normal;
  let playing = 0,
    origin = 0,
    last = 0;
  const current = () => choices[key];
  const description = (f: Frame, id: number) => {
    const g = data.groups[id],
      [, , n, post, , , inside, order, action, active] = f.g[id];
    return !n
      ? 'No active members remain.'
      : !active
        ? 'In reserve · ' + n + ' of ' + g.initial + ' present.'
        : (method[order] ?? 'Assigned') +
          ' · ' +
          SUPPLY_POSTS[post].name +
          ' · ' +
          (intent[action] ?? action) +
          '. ' +
          inside +
          ' of ' +
          n +
          ' inside the assigned circle.';
  };
  function map(f: Frame) {
    const phase = SUPPLY_PHASES[supplyPhase(f.t)],
      chosen = Number(unit.value);
    const watched = f.g[chosen];
    const translate = (g: Position) => 'translate(' + g[0] / 10 + ' ' + g[1] / 10 + ')';
    const shown = (i: number) => which !== -1 || data.groups[i].side === team;
    // The circles are the same five physical radii as the scoring engine.
    const lines: string[] = [],
      posts: string[] = [],
      groups: string[] = [];
    for (const i of [0, 1])
      if (f.z[3 + i] === i)
        for (let p = 0; p < 3; p++)
          if (f.z[p] === i)
            lines.push(
              '<path d="M0 ' +
                SUPPLY_POSTS[3 + i].z +
                'L' +
                SUPPLY_POSTS[p].x +
                ' 0" stroke="' +
                ink(i) +
                '" stroke-width="2.5" stroke-dasharray="6 6"/>',
            );
    for (const [i, post] of SUPPLY_POSTS.entries()) {
      const owner = f.z[i],
        paint = ink(owner),
        z = post.z;
      const height = i < 3 ? -post.radius - 24 : (z < 0 ? -1 : 1) * 59;
      const name = i >= 3 ? post.name.split(' ')[0] : post.name;
      posts.push(`<g transform="translate(${post.x} ${z})">
      <circle r="${post.radius}" fill="${paint}" fill-opacity=".12" stroke="${paint}" stroke-width="2.5"/>
      <text class="title" y="${height}" fill="${paint}">${name}</text>
      <text class="price" y="6" fill="#ffefce">${phase.weights[i] / 10}</text>
      </g>`);
    }
    for (const [i, g] of f.g.entries()) {
      if (!shown(i) || !g[2]) continue;
      const t = data.groups[i].side,
        hue = ink(t);
      const mark = t ? '<path d="M0 -10 10 0 0 10 -10 0Z"/>' : '<circle r="8.4"/>';
      groups.push(
        `<g data-group="${i}" transform="${translate(g)}" stroke="#101d1c" stroke-width="2" fill="${hue}"><title>${data.groups[i].name}</title>${mark}<circle r="13" fill="transparent" stroke="none"/></g>`,
      );
    }
    const [x, z, n, post, tx, tz] = watched;
    let focus = '';
    if (n) {
      const word = army[data.groups[chosen].side];
      const line =
        which >= 0
          ? reel
              .slice(Math.max(0, index - 14), index + 1)
              .map((a) => {
                const [x, z] = a.g[chosen];
                return `${x / 10},${z / 10}`;
              })
              .join(' ')
          : '';
      const dist = Math.hypot(x - tx, z - tz);
      const edge = x >= 0 ? 1 : -1;
      const y = Math.max(-201, Math.min(195, z / 10));
      const end = edge * 225;
      focus = `<g pointer-events="none">
       <polyline points="${line}" fill="none" stroke="#fff" stroke-width="3.5" opacity=".65"/>
       ${dist > 75 ? `<path d="M${x / 10} ${z / 10}L${tx / 10} ${tz / 10}" stroke="#ffe29b" stroke-width="2.5" stroke-dasharray="5 3" marker-end="url(#arrow)"/>` : ''}
       <path d="M${x / 10} ${z / 10}L${end} ${y}" stroke="#fff1bf" stroke-width="1.5"/>
       <circle cx="${x / 10}" cy="${z / 10}" r="14" fill="none" stroke="#fff1bf" stroke-width="3"/>
       <circle cx="${x / 10}" cy="${z / 10}" r="6" fill="${ink(data.groups[chosen].side)}"/>
       <text x="${edge * 269}" y="${y + 6}" class="title" fill="#ffefcc">${n} left</text>
      </g>`;
      document.getElementById('description')!.textContent =
        word +
        ' · ' +
        data.groups[chosen].name +
        ' at ' +
        fmt(f.t) +
        ', assigned to ' +
        SUPPLY_POSTS[post].name;
    }
    for (const [id, html] of [
      ['routes', lines.join('')],
      ['posts', posts.join('')],
      ['units', groups.join('')],
      ['focus', focus],
    ])
      document.getElementById(id)!.innerHTML = html;
    set('detail', description(f, chosen));
  }
  function render() {
    const f = reel[index];
    set('clock', fmt(which < 0 ? tick : f.t, which >= 0));
    set('phase', SUPPLY_PHASES[supplyPhase(f.t)].name);
    set('red', String(f.p[0]));
    set('blue', String(f.p[1]));
    set('perspective', which === -1 ? army[team] + ' and public claims' : 'Both sides · recorded positions');
    slider.value = String(index);
    slider.setAttribute('aria-valuetext', fmt(f.t, true));
    map(f);
  }
  function stop() {
    if (playing) cancelAnimationFrame(playing);
    playing = 0;
    set('play', 'Play');
  }
  function locate(at: number) {
    index = reel.findIndex((f) => f.t >= at);
    if (index === -1) index = reel.length - 1;
  }
  function jump(at: number) {
    stop();
    locate(at);
    render();
  }
  function advance(now: number) {
    const t = Math.floor(origin + (now - last) * 0.08);
    const prior = index;
    while (index < reel.length - 1 && reel[index + 1].t <= t) index++;
    if (index !== prior) render();
    if (index === reel.length - 1) stop();
    else playing = requestAnimationFrame(advance);
  }
  function roster() {
    const prev = which < 0 ? current().unit : Number(unit.value);
    unit.replaceChildren(
      ...data.groups.flatMap((g, i) =>
        which !== -1 || g.side === team ? [new Option(g.name, String(i))] : [],
      ),
    );
    unit.value = String(prev);
  }
  function ending(n: number, auto = false) {
    const at = which < 0 ? tick : reel[index].t;
    stop();
    which = n;
    reel = n === 0 ? normal : [...normal.filter((f) => f.t < tick), ...data.paths[key]];
    slider.max = String(reel.length - 1);
    el('brief').hidden = true;
    el('debrief').hidden = el('scrub').hidden = false;
    const c = current();
    set('finding', c.outcome);
    for (const [j, name] of ['initial', 'keep'].entries()) {
      const button = el(name);
      const last = (j === 0 ? normal : data.paths[key]).at(-1)!;
      const win = last.p[0] > last.p[1] ? 0 : 1;
      button.setAttribute('aria-pressed', String(j === n));
      button.querySelector('span')!.textContent = j === 0 ? c.instruction : 'Keep current orders';
      button.querySelector('strong')!.textContent = last.p.join('–');
      button.querySelector('strong')!.style.color = ink(win);
    }
    set('effect', c.effects[n]);
    roster();
    jump(at);
    if (auto) {
      el('finding').focus({ preventScroll: true });
      if (matchMedia('(max-width:760px)').matches) el('situation').scrollIntoView({ block: 'start' });
      if (!matchMedia('(prefers-reduced-motion: reduce)').matches) el('play').click();
    }
  }
  function reset() {
    stop();
    key = select.value;
    [tick, team] = key.split('-').map(Number);
    which = -1;
    reel = normal;
    el('brief').hidden = false;
    el('debrief').hidden = el('scrub').hidden = true;
    const c = current();
    set('question', c.question);
    set('task', c.task);
    set('side', shape(team) + ' ' + army[team] + ' · ' + fmt(tick));
    el('side').style.color = ink(team);
    set('message', c.situation);
    set('news', c.news);
    el('act').querySelector('b')!.textContent = c.instruction;
    el('act').querySelector('span')!.textContent = c.receive;
    roster();
    jump(tick - 1);
  }
  el('act').onclick = () => ending(0, true);
  el('stay').onclick = () => ending(1, true);
  el('initial').onclick = () => ending(0);
  el('keep').onclick = () => ending(1);
  el('play').onclick = () => {
    if (playing) return stop();
    if (index === reel.length - 1) jump(tick);
    set('play', 'Pause');
    origin = reel[index].t;
    last = performance.now();
    playing = requestAnimationFrame(advance);
  };
  el('end').onclick = () => jump(Infinity);
  el('before').onclick = () => jump(tick);
  el('moved').onclick = () => jump(current().move);
  el('change').onclick = () => jump(current().change);
  el('reset').onclick = () => {
    reset();
    el('act').focus({ preventScroll: true });
  };
  slider.oninput = () => {
    stop();
    index = Number(slider.value);
    render();
  };
  unit.onchange = render;
  document.getElementById('units')!.addEventListener('click', (e) => {
    const id = (e.target as Element).closest<SVGGElement>('[data-group]')?.dataset.group;
    if (id !== undefined) {
      unit.value = id;
      render();
    }
  });
  select.onchange = () => {
    location.hash = select.value;
    reset();
  };
  const route = () => {
    const k = location.hash.slice(1);
    if (Object.hasOwn(choices, k)) select.value = k;
    reset();
  };
  window.onhashchange = route;
  route();
  el('loading').hidden = true;
  el('situation').hidden = false;
}

fetch(framesURL)
  .then((r) => {
    if (!r.ok) throw Error('Recording unavailable');
    return r.json();
  })
  .then(movie)
  .catch(() => {
    set(
      'loading',
      'The recording could not load. Try reloading, or play the full battle from the link above.',
    );
  });
