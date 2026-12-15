// Distance to the nearest blocked cell centre. Two 1-D lower envelopes of
// parabolas give exact squared Euclidean distances in linear time.
function distances(width: number, height: number, blocked: Uint8Array) {
  const size = Math.max(width, height);
  const out = Float32Array.from(blocked, (b) => (b ? 0 : 1e8));
  const costs = new Float64Array(size),
    sites = new Int32Array(size),
    cuts = new Float64Array(size + 1);
  function transform(offset: number, stride: number, n: number) {
    for (let i = 0; i < n; i++) costs[i] = out[offset + i * stride];
    let top = 0;
    cuts[0] = -Infinity;
    cuts[1] = Infinity;
    sites[0] = 0;
    for (let x = 1; x < n; x++) {
      let cross;
      for (;;) {
        const p = sites[top];
        cross = (costs[x] + x * x - (costs[p] + p * p)) / (2 * (x - p));
        if (cross > cuts[top]) break;
        top--;
      }
      sites[++top] = x;
      cuts[top] = cross;
      cuts[top + 1] = Infinity;
    }
    top = 0;
    for (let x = 0; x < n; x++) {
      while (cuts[top + 1] < x) top++;
      const p = sites[top];
      out[offset + x * stride] = costs[p] + (x - p) * (x - p);
    }
  }
  for (let y = 0; y < height; y++) transform(y * width, 1, width);
  for (let x = 0; x < width; x++) transform(x, width, height);
  return out;
}

export interface Route {
  next: number;
  clearance: number;
}
/** A deterministic work allowance, independent of elapsed time. Projection
 * probes inside solid cells and nodes removed from the heap both cost one. */
export interface SearchBudget {
  limit: number;
  expanded: number;
  exhausted: boolean;
}
function consume(budget: SearchBudget) {
  if (budget.expanded >= budget.limit) {
    budget.exhausted = true;
    return false;
  }
  budget.expanded++;
  return true;
}

export class NavigationGrid {
  readonly distanceSquared: Float32Array;
  private readonly cost: Float64Array;
  private readonly priority: Float64Array;
  private readonly parent: Int32Array;
  private readonly heap: Int32Array;
  private readonly index: Int32Array;
  private readonly touched: Int32Array;
  private readonly cache = new Map<number, Route | null>();
  private count = 0;
  private size = 0;
  constructor(
    readonly width: number,
    readonly height: number,
    blocked: Uint8Array,
    readonly radius = 1,
  ) {
    const n = width * height;
    this.distanceSquared = distances(width, height, blocked);
    this.cost = new Float64Array(n).fill(Infinity);
    this.priority = new Float64Array(n);
    this.parent = new Int32Array(n);
    this.heap = new Int32Array(n);
    this.index = new Int32Array(n).fill(-1);
    this.touched = new Int32Array(n);
  }
  private open(cell: number) {
    return this.distanceSquared[cell] >= this.radius * this.radius;
  }
  private nearest(cell: number, budget?: SearchBudget) {
    if (!Number.isInteger(cell) || cell < 0 || cell >= this.cost.length) return -1;
    if (this.open(cell)) return cell;
    const cx = cell % this.width,
      cy = Math.floor(cell / this.width);
    let best = -1,
      d2 = Infinity;
    for (let r = 1; r < Math.max(this.width, this.height) && r * r <= d2; r++) {
      for (let j = -r; j <= r; j++) {
        for (let side = 0; side < 4; side++) {
          if (budget && !consume(budget)) return -1;
          const x = cx + (side < 2 ? j : side === 2 ? r : -r),
            y = cy + (side >= 2 ? j : side === 0 ? r : -r);
          if (x < 0 || y < 0 || x >= this.width || y >= this.height) continue;
          const i = y * this.width + x;
          if (r * r + j * j < d2 && this.open(i)) {
            d2 = r * r + j * j;
            best = i;
          }
        }
      }
    }
    return best;
  }
  private put(k: number, id: number) {
    this.heap[k] = id;
    this.index[id] = k;
  }
  private push(id: number) {
    let k = this.index[id];
    if (k < 0) k = this.size++;
    while (k > 0) {
      const up = (k - 1) >>> 1;
      if (this.priority[this.heap[up]] <= this.priority[id]) break;
      this.put(k, this.heap[up]);
      k = up;
    }
    this.put(k, id);
  }
  private pop() {
    const first = this.heap[0],
      last = this.heap[--this.size];
    let k = 0;
    while (2 * k + 1 < this.size) {
      let child = 2 * k + 1;
      if (child + 1 < this.size && this.priority[this.heap[child + 1]] < this.priority[this.heap[child]])
        child++;
      if (this.priority[last] <= this.priority[this.heap[child]]) break;
      this.put(k, this.heap[child]);
      k = child;
    }
    if (this.size) this.put(k, last);
    this.index[first] = -2;
    return first;
  }
  route(from: number, to: number) {
    const key = from * this.cost.length + to;
    if (this.cache.has(key)) return this.cache.get(key)!;
    const result = this.search(from, to);
    if (this.cache.size >= 512) this.cache.clear();
    this.cache.set(key, result);
    return result;
  }
  /** One shared centreline for a group that must negotiate more than
   * one barrier. Keep ordinary cached next-step queries allocation-light. */
  trace(from: number, to: number, budget?: SearchBudget) {
    const path: number[] = [];
    this.search(from, to, path, budget);
    return path;
  }
  private search(from: number, to: number, trace?: number[], budget?: SearchBudget): Route | null {
    const start = this.nearest(from, budget),
      goal = this.nearest(to, budget);
    if (start < 0 || goal < 0) return null;
    if ((!trace && start !== from) || start === goal) {
      trace?.push(start);
      return { next: start, clearance: Math.sqrt(this.distanceSquared[start]) };
    }
    while (this.count) {
      const i = this.touched[--this.count];
      this.cost[i] = Infinity;
      this.index[i] = -1;
    }
    this.size = 0;
    const w = this.width,
      gx = goal % w,
      gy = Math.floor(goal / w);
    this.touched[this.count++] = start;
    this.cost[start] = this.priority[start] = 0;
    this.push(start);
    while (this.size) {
      if (budget && !consume(budget)) return null;
      const here = this.pop();
      if (here === goal) {
        const path: number[] = [];
        for (let i = goal; i !== start; i = this.parent[i]) path.push(i);
        if (trace) {
          trace.push(start);
          for (let n = path.length - 1; n >= 0; n--) trace.push(path[n]);
        }
        // Walk straight runs without cutting corners. Look ahead 24 m for width changes.
        let next = path.at(-1)!,
          clearance = this.distanceSquared[start];
        const step = next - start;
        for (let n = 0; n < Math.min(12, path.length); n++) {
          const p = path[path.length - 1 - n];
          if (p === next + step) next = p;
          clearance = Math.min(clearance, this.distanceSquared[p]);
        }
        return { next, clearance: Math.sqrt(clearance) };
      }
      const x = here % w,
        y = Math.floor(here / w);
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          if (x + dx < 0 || x + dx >= w || y + dy < 0 || y + dy >= this.height) continue;
          const id = here + dy * w + dx;
          if (this.index[id] === -2 || !this.open(id)) continue;
          if (dx && dy && (!this.open(here + dx) || !this.open(here + dy * w))) continue;
          const cost = this.cost[here] + (dx && dy ? Math.SQRT2 : 1);
          if (cost >= this.cost[id]) continue;
          if (this.cost[id] === Infinity) this.touched[this.count++] = id;
          this.parent[id] = here;
          this.cost[id] = cost;
          const rx = Math.abs(gx - x - dx),
            ry = Math.abs(gy - y - dy);
          this.priority[id] = cost + Math.max(rx, ry) + (Math.SQRT2 - 1) * Math.min(rx, ry);
          // Bounded group paths may trade path optimality for predictability.
          // Legacy next-step queries keep their exact heuristic and addition order.
          if (budget) this.priority[id] += 0.08 * Math.max(rx, ry);
          this.push(id);
        }
    }
    return null;
  }
}
