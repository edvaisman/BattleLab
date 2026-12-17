/** One message-passing round on a star graph. Friendly group and proposed
 * order nodes send separate attention-weighted messages to headquarters.
 * Its recurrent state goes back to each proposal through the same readout.
 * No roster slot, side label, scenario ID or absolute seed in the network. */
export interface Observation {
  context: number[];
  groups: number[][];
  plans: number[][];
}
export const GROUP = 16,
  PLAN = 36,
  CONTEXT = 18,
  HIDDEN = 16;
export interface Prediction {
  logits: number[];
  memory: number[];
}
export interface Decision extends Prediction {
  index: number;
}
// Only supplied by the headless learner. Neither callbacks nor model files
// can arrive in a mission, save, command or player-controlled link.
export type Sampler = (
  side: 0 | 1,
  tick: number,
  input: Observation,
  memory: number[],
  proposals: readonly string[],
) => Decision;

const H = HIDDEN;
const shapes = {
  group: [GROUP, H],
  groupGate: [H, 1],
  plan: [PLAN, H],
  planGate: [H, 1],
  input: [CONTEXT + H * 2, H * 3],
  recurrent: [H, H * 3],
  actor: [H * 2, 32],
  logit: [32, 1],
} as const;
type Layer = keyof typeof shapes;
type Weights = Record<Layer, number[]>;
export interface Model {
  version: 1;
  layers: Weights;
}

export function parseModel(raw: unknown): Model {
  const model = raw as Model;
  if (model?.version !== 1) throw new Error('Unsupported neural General version');
  for (const key of Object.keys(shapes) as Layer[]) {
    const [n, m] = shapes[key],
      a = model.layers?.[key];
    if (
      !Array.isArray(a) ||
      a.length !== (n + 1) * m ||
      !a.every((x) => Number.isFinite(x) && Math.abs(x) <= 100)
    )
      throw new Error('Invalid neural General layer ' + key);
  }
  return model;
}

// Each array holds an out × in row-major matrix followed by its bias.
function linear(w: number[], x: number[], n: number) {
  const y = new Array<number>(n);
  let k = 0;
  for (let i = 0; i < n; i++) {
    let v = w[w.length - n + i];
    for (let j = 0; j < x.length; j++) v += w[k++] * x[j];
    y[i] = v;
  }
  return y;
}
function attention(nodes: number[][], gate: number[], H: number) {
  const scores = nodes.map((node) => linear(gate, node, 1)[0]);
  const high = Math.max(...scores);
  const out = new Array<number>(H).fill(0);
  let sum = 0;
  for (let i = 0; i < nodes.length; i++) {
    const a = Math.exp(scores[i] - high);
    for (let j = 0; j < H; j++) out[j] += a * nodes[i][j];
    sum += a;
  }
  return out.map((x) => x / sum);
}

const sigmoid = (x: number) => 1 / (1 + Math.exp(-x));
const round = (x: number) => Math.round(x * 1e6) / 1e6;
export const initialMemory = () => new Array<number>(H).fill(0);
export function predict(model: Model, obs: Observation, previous: number[]): Prediction {
  return forward(model.layers, obs, previous, HIDDEN, false);
}

/** The original actor reads [proposal, state]. The chain actors also
 * read each proposal's elementwise interaction with the recurrent state.
 * All three use exactly the same gate ordering and review quantization. */
export function forward(
  w: Model['layers'],
  obs: Observation,
  previous: number[],
  H: number,
  interaction: boolean,
): Prediction {
  const groups = obs.groups.map((g) => linear(w.group, g, H).map(Math.tanh));
  const plans = obs.plans.map((p) => linear(w.plan, p, H).map(Math.tanh));
  const x = [...obs.context, ...attention(groups, w.groupGate, H), ...attention(plans, w.planGate, H)];
  const a = linear(w.input, x, 3 * H),
    b = linear(w.recurrent, previous, 3 * H);
  // PyTorch GRU gate order r,z,n. Quantize the state crossing a review
  // boundary and the scores used in comparisons, including stable ties.
  const memory = previous.map((old, i) => {
    const reset = sigmoid(a[i] + b[i]);
    const retain = sigmoid(a[i + H] + b[i + H]);
    const next = Math.tanh(a[i + 2 * H] + reset * b[i + 2 * H]);
    return round(retain * old + (1 - retain) * next);
  });
  const logits = plans.map((p) => {
    const inputs = interaction ? [...p, ...memory, ...p.map((x, i) => x * memory[i])] : [...p, ...memory];
    const h = linear(w.actor, inputs, 2 * H).map(Math.tanh);
    return round(linear(w.logit, h, 1)[0]);
  });
  return { logits, memory };
}

export function greedy(model: Model, obs: Observation, previous: number[]): Decision {
  const result = predict(model, obs, previous);
  return {
    ...result,
    index: result.logits.indexOf(Math.max(...result.logits)),
  };
}
