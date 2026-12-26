import './style.css';
import { Chart } from './chart.js';
import type { Extent } from './terrain.js';
import type { Replay } from './comparison.js';
import type { State, Command, Result } from './engine.js';
import {
  fields,
  first,
  fromLink,
  valid,
  rivals,
  teams,
  sides,
  pauses,
  url,
  time,
  exact,
  type Duration,
  type Setup,
} from './rules.js';
import { heading, inspection, panel, reviewDetails, reports, score, tag } from './presentation.js';
import { title } from './presentation.js';
import { planner, preview as watchPreview, suggestion } from './standing-panel.js';
import { commanderLab } from './receiver-panel.js';
import { instruction, type Instruction } from './standing.js';
import { lab, turn, preview, memoryLab, memoryPanel } from './reply-panel.js';
import { below, finalPanel, transport, inspectMovie, movieReport, notes } from './aftermath.js';

const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const set = (id: string, value: string) => {
  el(id).innerHTML = value;
};
const say = (id: string, value: string) => {
  el(id).textContent = value;
};
const dialog = el<HTMLDialogElement>('options');
const meter = el<HTMLProgressElement>('meter');
const progress = el('progress'),
  battle = el('battle');
let s: State | undefined;
let settings: Setup = { ...first };
let slot = 2,
  selected = -1;
let duration: Duration = 100;
let watch: Instruction = suggestion;
let extent: Extent = 'front';
let movie: Replay | undefined;
let index = 0,
  animation = 0;
let worker: Worker | undefined;
let busy = false;
let pending: Command['type'] = 'start',
  focusId = '';
const chart = new Chart(el<HTMLCanvasElement>('map'), inspect);
const scrollToTop = () => window.scrollTo({ top: 0, behavior: 'instant' });
if (import.meta.env?.VITE_DECISIONS !== '1') el('lessons').hidden = true;

function draw() {
  if (!s || battle.hidden || (!s.live && !movie)) return;
  say('extent', extent === 'front' ? 'Zoom in' : extent === 'circle' ? 'Full field' : 'Front line');
  el('extent').setAttribute('aria-label', el('extent').textContent!);
  chart.paint({ state: s, active: slot, selected, extent, movie, index });
}
new ResizeObserver(draw).observe(el('map'));
function inspect(id: number) {
  if (!s || busy) return;
  pause();
  selected = id;
  showInspector();
  draw();
}
function showInspector() {
  if (!s) return;
  if (s.live) set('inspector', inspection(s.live.view, s.live.plan, selected));
  if (movie) set('inspector', inspectMovie(movie, index, selected));
}
function mapScore() {
  if (!s) return;
  if (s.live) {
    const v = s.live.view;
    set('mapbar', score(s.setup, v.own, v.other, v.target));
    say('mapclock', time(v.tick) + ' · Paused');
  } else if (movie) {
    const f = movie.frames[index];
    set('mapbar', score(s.setup, f.score[0], f.score[1], s.last!.target));
    say('mapclock', exact(f.tick) + ' · Replay');
    const scrub = el<HTMLInputElement>('scrub');
    scrub.value = String(index);
    scrub.setAttribute('aria-valuetext', exact(f.tick));
    say('clock', exact(f.tick) + ' / ' + time(movie.result.tick));
    if (selected >= 0 && document.activeElement !== el('inspect')) showInspector();
  }
  draw();
}
function pause() {
  cancelAnimationFrame(animation);
  animation = 0;
  if (el('play')) say('play', 'Play 8×');
}
function play() {
  if (!movie) return;
  if (animation) {
    pause();
    return;
  }
  if (index >= movie.frames.length - 1) index = 0;
  const start = performance.now(),
    base = index;
  say('play', 'Pause');
  const tick = (now: number) => {
    if (!movie) return;
    const next = Math.min(movie.frames.length - 1, base + Math.floor((now - start) / 62.5));
    if (next !== index || base === next) {
      index = next;
      mapScore();
    }
    if (index === movie.frames.length - 1) pause();
    else animation = requestAnimationFrame(tick);
  };
  animation = requestAnimationFrame(tick);
}
function selectMovie(previous: boolean, at?: number) {
  if (!s?.movie) return;
  pause();
  const keep = at ?? movie?.frames[index]?.tick ?? s.movie.frames[0].tick;
  movie = previous ? s.comparison!.previous : s.movie;
  const next = movie.frames.findIndex((f) => f.tick >= keep);
  index = next < 0 ? movie.frames.length - 1 : next;
  for (let i = 0; i <= 1; i++)
    el('attempt-' + i)?.setAttribute('aria-pressed', String(Boolean(i) === previous));
  el('transport').hidden = false;
  set('transport', transport(movie));
  set('legend', movieReport(s, movie));
  set('below', below(s, movie.report));
  showInspector();
  mapScore();
}
function paint(liveUpdate = false) {
  if (!s) return;
  progress.hidden = true;
  battle.hidden = false;
  el<HTMLButtonElement>('undo').disabled = !s.remainingUndo;
  if (!liveUpdate) {
    set('heading', heading(s));
    say('setup', fields[s.setup.field] + ' · Seed ' + s.setup.seed + ' · Start ' + time(s.setup.start));
    const link = el<HTMLAnchorElement>('copy');
    link.href = url(s.setup);
    link.textContent = 'Copy setup link';
    set('below', below(s));
  }
  el('left').hidden = !s.live && !s.movie;
  if (s.live) {
    movie = undefined;
    index = 0;
    el('transport').hidden = true;
    set('transport', '');
    set('command', panel(s, slot, duration));
    set(
      'legend',
      '<span><i class="ring"></i>Control zone</span><span><i class="dash">⇢</i>Proposed order</span>' +
        (s.live.view.contact
          ? '<span><i class="question side' + (1 - s.setup.side) + '">?</i>Last sighting</span>'
          : '') +
        (s.last ? '<span><i class="trail side' + s.setup.side + '"></i>Recent path</span>' : ''),
    );
    mapScore();
    showInspector();
  } else {
    set('command', finalPanel(s));
    if (s.movie)
      selectMovie(
        false,
        s.standing?.order?.tick ?? s.standing?.first?.tick ?? s.trial?.moment.tick ?? s.movie.frames[0].tick,
      );
  }
}
function targetSlot(state: State) {
  const p = state.live?.plan;
  if (!p) return -1;
  const a = p.army.options[p.army.index];
  return a.focus >= 0
    ? a.focus
    : (p.commanders.find((c) => c.options.length > 1)?.slot ??
        p.commanders.find((c) => c.options[c.index].orders.length)?.slot ??
        1);
}
function done(next: State) {
  const sameTurn = pending === 'plan' || pending === 'reset';
  const change = next.live?.plan.army.index !== s?.live?.plan.army.index;
  s = next;
  busy = false;
  el('command').inert = false;
  if (!sameTurn || change || pending === 'reset') {
    slot = targetSlot(s);
    selected = -1;
  }
  if (!sameTurn) {
    movie = undefined;
    extent = 'front';
  }
  paint(sameTurn);
  if (!sameTurn) {
    scrollToTop();
    el('mission').focus({ preventScroll: true });
    say('announce', s.live ? 'Orders due at ' + time(s.live.view.tick) : 'Battle finished');
  } else {
    el(focusId)?.focus({ preventScroll: true });
    say('announce', 'Plan updated. ' + el('purpose').textContent);
  }
}
function fail(message: string) {
  worker?.terminate();
  worker = undefined;
  busy = false;
  s = undefined;
  movie = undefined;
  pause();
  progress.hidden = false;
  battle.hidden = true;
  meter.hidden = true;
  say('activity', 'Battle paused');
  say('detail', message);
  say('tip', 'No saved battles have changed.');
  el('restart').hidden = false;
  el<HTMLButtonElement>('undo').disabled = true;
  scrollToTop();
}
function request(cmd: Command, restore = '') {
  if (busy || !worker) return;
  pause();
  pending = cmd.type;
  focusId = restore;
  busy = true;
  if (cmd.type === 'plan' || cmd.type === 'reset') {
    el('command').inert = true;
  } else {
    battle.hidden = true;
    progress.hidden = false;
    el<HTMLButtonElement>('undo').disabled = true;
    el('restart').hidden = true;
    meter.hidden = false;
    meter.removeAttribute('value');
    say(
      'activity',
      cmd.type === 'tactic'
        ? 'Testing one commander tactic'
        : cmd.type === 'pair'
          ? 'Restoring the standing order'
          : cmd.type === 'standing'
            ? 'Playing two battles'
            : cmd.type === 'test'
              ? 'Replaying one decision'
              : cmd.type === 'return'
                ? s?.standing
                  ? 'Returning to your orders'
                  : 'Restoring both attempts'
                : cmd.type === 'start'
                  ? fields[settings.field]
                  : cmd.type === 'undo'
                    ? 'Returning to your order'
                    : cmd.type === 'baseline'
                      ? 'Trying the trained plan'
                      : 'Orders sent',
    );
    say(
      'detail',
      cmd.type === 'start' ? 'Preparing two armies of 1,500.' : 'Following the battle on the field.',
    );
    say('tip', 'Your device runs the battle. You can start a new one at any time.');
    scrollToTop();
  }
  worker.postMessage(cmd);
}
function start(setup: Setup, writeUrl = true) {
  pause();
  worker?.terminate();
  busy = false;
  settings = valid(setup);
  s = undefined;
  movie = undefined;
  duration = 100;
  watch = suggestion;
  selected = -1;
  slot = 2;
  if (writeUrl) history.replaceState(null, '', url(settings));
  try {
    const local = new Worker(new URL('./field.worker.ts', import.meta.url), { type: 'module' });
    worker = local;
    local.onmessage = ({ data }: MessageEvent<Result>) => {
      if (worker !== local) return;
      switch (data.type) {
        case 'loading':
          {
            const limit = Math.max(1, data.target - data.from);
            meter.max = limit * (data.battle ? 2 : 1);
            meter.value = (data.battle === 2 ? limit : 0) + Math.min(limit, data.tick - data.from);
            if (data.battle)
              say(
                'activity',
                data.battle === 1 ? '1 of 2 · Without standing order' : '2 of 2 · With standing order',
              );
          }
          say('detail', fields[settings.field] + ' · Battle clock ' + time(data.tick));
          return;
        case 'test-failed':
          busy = false;
          paint();
          modal('Test unavailable', '<p>' + tag(data.message) + '</p>');
          return;
        case 'failed':
          fail(data.message);
          return;
        case 'state':
          done(data.state);
          return;
      }
    };
    local.onerror = () => {
      if (worker === local) fail('The battle engine could not start. Reload the page and try again.');
    };
    local.onmessageerror = () => {
      if (worker === local) fail('Unable to read this turn. Start a new battle.');
    };
    request({ type: 'start', setup: settings });
  } catch {
    fail('Your browser could not start the battle engine.');
  }
}

function modal(title: string, content: string) {
  pause();
  say('dtitle', title);
  set('contents', content);
  dialog.showModal();
  dialog.scrollTop = 0;
}
dialog.addEventListener('close', () => {
  if (!dialog.open) el('contents').replaceChildren();
});
function setupPanel() {
  const options = (items: Record<string, string>, selected: string | number) =>
    Object.entries(items)
      .map(
        ([key, text]) =>
          `<option value="${tag(key)}" ${String(selected) === key ? 'selected' : ''}>${tag(text)}</option>`,
      )
      .join('');
  modal(
    'New battle',
    `<form id="choose">
 <div class="formrow map-choice"><label>Battlefield<select name="field">${options(fields, settings.field)}</select></label>
 <label>Your army<select name="side">${options({ 0: sides[0], 1: sides[1] }, settings.side)}</select></label></div>
 <div class="formrow team-choice"><label>Your command team<select name="team">${options(teams, settings.team ?? 'neural-v2')}</select></label>
 <label>Rival General<select name="rival">${options(rivals, settings.rival)}</select></label></div>
 <div class="formrow"><label>Take over at<select name="start">${options(Object.fromEntries(pauses.map((t) => [t, time(t)])), settings.start)}</select></label>
 <label>Seed<input name="seed" type="number" inputmode="numeric" required step="1" min="1" max="2147483647" value="${settings.seed}"/></label></div>
 <p class="muted">★ HQ sets the plan. Field commanders choose how to carry it out. Original uses the trained pair. Neon self-play practiced against itself and other teams. The 45K and 113K teams learned by imitation. K means a thousand parameters.</p>
 <p class="muted">Taking over pauses at the first available decision from that time. A new battle clears your attempts here. It leaves launcher saves untouched.</p>
 <div class="actions"><button type="submit" class="gold">Start battle</button><button type="button" data-act="first">Ridge vs Daring</button><button type="button" data-act="balanced">Ridge vs Balanced</button></div>
 </form>`,
  );
  el<HTMLFormElement>('choose').onsubmit = (e) => {
    e.preventDefault();
    const d = new FormData(e.currentTarget as HTMLFormElement);
    const choice = valid({
      field: d.get('field'),
      side: Number(d.get('side')),
      seed: Number(d.get('seed')),
      rival: d.get('rival'),
      team: d.get('team'),
      start: Number(d.get('start')),
    } as Setup);
    dialog.close();
    start(choice);
  };
}
function standBy(state: State) {
  const live = state.live;
  if (!live) return;
  const a = live.plan.army;
  const chosen = a.options[a.index];
  modal('Standing order', planner(watch, live.view.tick, title(chosen.id, chosen.focus)));
  const form = el<HTMLFormElement>('watch');
  const local = el<HTMLInputElement>('watch-local');
  const answer = el<HTMLSelectElement>('watch-reply');
  const read = () => {
    const data = new FormData(form);
    return instruction({
      trigger: data.get('trigger'),
      reply: data.get('reply'),
      ...(data.get('reply') === 'reinforce' && local.checked ? { fallback: 'local' } : {}),
      sector: Number(data.get('sector')),
      seconds: Number(data.get('seconds')),
    } as Instruction);
  };
  form.onchange = () => {
    const show = answer.value === 'reinforce';
    el('local-option').hidden = !show;
    if (!show) local.checked = false;
    set('standing-preview', watchPreview(read(), live.view.tick));
  };
  form.onsubmit = (event) => {
    event.preventDefault();
    watch = read();
    dialog.close();
    request({ type: 'standing', version: state.version, rule: watch });
  };
}
function help() {
  modal(
    'How to play',
    `<p>Choose a command team for either army in New battle. Each trained General and commander remembers its own observations. Take over your General at a single decision. Your army has three commanders and ten formations. The map is paused until you send orders.</p>
 <ol><li><b>Read the report.</b> The diamond is an old sighting. Your rival’s live positions stay hidden. Select any numbered formation to inspect it.</li>
 <li><b>Choose an order.</b> ★ marks the trained recommendation. Changing your order rebuilds all three plans. A commander may keep existing assignments.</li>
 <li><b>Inspect a commander.</b> Gold outlines show who answers to them. Pick a legal tactic if there’s a choice, or trust the commander. Dashed arrows show new goals. Actual paths may differ.</li>
 <li><b>Send orders.</b> Your decision applies once. The trained team handles intervening reviews. Choose 5, 15 or 30 seconds to pause at the next available decision, or finish the battle.</li>
 <li><b>Set a standing order.</b> Test one response to a future report. For example, tell the General to reinforce a command that reports pressure. You can allow a local defense or counterattack if no transfer is possible. When help changes hands, try another legal tactic for its new commander if one is available. Both runs use your current plan. Select either replay to see the difference, then return to your turn.</li>
 <li><b>Look back at memory.</b> After a battle, choose What did memory change? when available. Compare the latest run to one in which a leader makes the choice suggested by a fresh copy of its network.</li>
 <li><b>Compare two endings.</b> Finish, choose Try another order and finish from the same position. You can see both armies in the replay. Undo remembers four decisions during this visit.</li>
 <li><b>Test a reply.</b> After both endings, revisit the first different enemy orders or your first change after that. If a leader had a choice, try another option. You can also check which reports and memories affected that one review.</li></ol>
 <p>Lead inside the circle by more than 10% with enough troops present. The minimum changes as armies shrink. Each second of control earns one point. Partial seconds carry over. Whole points decide the winner at time.</p>
 <p class="muted">Map counters represent formation centers, with a line to the exact position when space is tight. Crossed bars mean spears, bows mean archers, one chevron marks mounted archers and two mark heavy cavalry. This exercise keeps its own temporary history on your device.</p>
 <button class="gold" data-act="close">Back to the field</button>`,
  );
}

function revealMap() {
  if (window.innerWidth < 900) el('left').scrollIntoView({ block: 'start' });
}
el('new').onclick = setupPanel;
el('help').onclick = help;
el('restart').onclick = () => start(settings);
el('undo').onclick = () => {
  if (s) request({ type: 'undo', version: s.version });
};
el('extent').onclick = () => {
  extent = extent === 'front' ? 'circle' : extent === 'circle' ? 'field' : 'front';
  draw();
};
el('copy').onclick = async (e) => {
  e.preventDefault();
  const href = el<HTMLAnchorElement>('copy').href;
  try {
    await navigator.clipboard.writeText(href);
    say('copy', 'Setup link copied');
  } catch {
    modal('Copy this setup', '<label>Setup only<input readonly id="url" value="' + tag(href) + '"/></label>');
    el<HTMLInputElement>('url').select();
  }
};
document.addEventListener('click', (e) => {
  const b = (e.target as Element).closest<HTMLButtonElement>('button[data-act]');
  if (!b) return;
  const id = Number(b.dataset.id),
    action = b.dataset.act;
  if (action === 'close') {
    dialog.close();
    return;
  }
  if (action === 'first' || action === 'balanced') {
    dialog.close();
    start(action === 'first' ? first : { ...first, rival: 'balanced-v1' });
    return;
  }
  if (busy || !s) return;
  const version = s.version;
  switch (action) {
    case 'commander-lab':
      if (s.movie && s.standing && s.receiver && s.receiver.selected === undefined)
        modal('Try a different tactic', commanderLab(s.receiver, s.movie, s.standing));
      break;
    case 'tactic':
      if (s.receiver && s.receiver.selected === undefined) {
        dialog.close();
        request({ type: 'tactic', version, index: id });
      }
      break;
    case 'pair':
      request({ type: 'pair', version });
      break;
    case 'standing-plan':
      standBy(s);
      break;
    case 'test-memory':
      if (s.recollections?.length) modal('What did memory change?', memoryLab(s));
      break;
    case 'run-memory': {
      const recollection = Number(el<HTMLSelectElement>('which-memory').value);
      if (!dialog.open || !s.recollections?.[recollection]) break;
      dialog.close();
      request({ type: 'test', version, pick: { recollection } });
      break;
    }
    case 'test-decision':
      if (s.moments?.length) modal('Test a reply', lab(s, 0));
      break;
    case 'match': {
      const menu = el<HTMLSelectElement>('which-option');
      if (s.moments && dialog.open && menu?.options[id]) {
        const info = dialog.querySelector<HTMLDetailsElement>('.information');
        if (info) info.open = false;
        menu.selectedIndex = id;
        menu.dispatchEvent(new Event('change', { bubbles: true }));
        menu.focus({ preventScroll: true });
        dialog.scrollTop = 0;
      }
      break;
    }
    case 'run-test': {
      const moment = Number(el<HTMLSelectElement>('which-turn').value);
      const alternative = Number(el<HTMLSelectElement>('which-option').value);
      dialog.close();
      request({ type: 'test', version, pick: { moment, alternative } });
      break;
    }
    case 'return':
      request({ type: 'return', version });
      break;
    case 'plan':
      request({ type: 'plan', slot: -1, index: Number(b.dataset.choice), version }, b.id);
      break;
    case 'slot':
      slot = id;
      selected = -1;
      paint(true);
      el('slot-' + id).focus({ preventScroll: true });
      break;
    case 'unit':
      inspect(id);
      revealMap();
      break;
    case 'reset':
      request({ type: 'reset', version }, 'army-' + s.live!.plan.army.normal);
      break;
    case 'issue':
      request({ type: 'issue', advance: duration, version });
      break;
    case 'undo':
      request({ type: 'undo', version });
      break;
    case 'baseline':
      request({ type: 'baseline', version });
      break;
    case 'reports':
      modal('Field reports', reports(s.live!.view));
      break;
    case 'review':
      modal('Order details', reviewDetails(movie?.report ?? s.last!));
      break;
    case 'jump': {
      const events = [s.comparison?.rival, s.comparison?.counter, s.comparison?.own];
      const at = events.find((k) => k?.tick === id);
      const earlier = movie === s.comparison?.previous;
      if (at) selected = ((earlier ? at.then : at.now)[0] ?? at.now[0] ?? at.then[0]).unit;
      selectMovie(movie === s.comparison?.previous, id);
      revealMap();
      break;
    }
    case 'activity': {
      const a = s.activity?.find((x) => x.unit === id);
      if (!a || !s.standing) break;
      selected = id;
      selectMovie(b.dataset.earlier === '1', a.start);
      revealMap();
      break;
    }
    case 'track': {
      const earlier = b.dataset.earlier === '1';
      const x = (earlier ? s.standing?.ordinary : s.standing?.execution)?.find((t) => t.unit === id);
      if (!x) break;
      selected = x.unit;
      selectMovie(earlier, x.arrived ?? x.lost ?? x.replaced ?? x.end);
      revealMap();
      break;
    }
    case 'movie':
      selectMovie(Boolean(id));
      revealMap();
      break;
    case 'toggle-attempt':
      selectMovie(movie === s.movie);
      el('switch-attempt')?.focus({ preventScroll: true });
      break;
    case 'play':
      play();
      break;
    case 'new':
      setupPanel();
      break;
    case 'share': {
      const a = document.createElement('a');
      a.download = 'battlelab-' + settings.field + '-' + settings.seed + '.txt';
      a.href = URL.createObjectURL(new Blob([notes(s)], { type: 'text/plain' }));
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 10000);
      break;
    }
  }
});
document.addEventListener('input', (e) => {
  const node = e.target as HTMLInputElement;
  if (node.id === 'scrub' && movie) {
    pause();
    index = Number(node.value);
    mapScore();
  }
});
document.addEventListener('change', (e) => {
  const node = e.target as HTMLSelectElement;
  if (!s || busy) return;
  if (node.id === 'which-memory' && s.recollections?.[Number(node.value)]) {
    set('memory-lab', memoryPanel(s, Number(node.value)));
  }
  if (node.id === 'which-turn' && s.moments) {
    set('turn-lab', turn(s, Number(node.value)));
    dialog.scrollTop = 0;
  }
  if (node.id === 'which-option' && s.moments) {
    set('replacement', preview(s, Number(el<HTMLSelectElement>('which-turn').value), Number(node.value)));
  }
  if (node.id === 'advance') duration = node.value === 'end' ? 'end' : (Number(node.value) as Duration);
  if (node.id === 'inspect') {
    inspect(Number(node.value));
    el('inspect').focus({ preventScroll: true });
  }
  if (node.id === 'tactic')
    request(
      { type: 'plan', version: s.version, slot: Number(node.dataset.slot), index: Number(node.value) },
      'tactic',
    );
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) pause();
});
try {
  start(fromLink(location.search), false);
} catch {
  fail('The setup link is incomplete. Choose a new battle or restart on Contested Ridge.');
}
