// Runs the planner off the main thread. Plain data in and out.
// { id, problem, timeMs, nodeLimit } -> { id, result }: plan the day.
// { id, live: ses, now, only? } -> { id, keep, best, all }: replan a dinner that's under way (src/live.js); with `only`,
// just for that serving time (in `best`).
import { solve } from './src/plan.js';
import { liveProblem, replan } from './src/live.js';

// Up to 37 serving times are tried, so each gets a share of the time: the agreed one most.
const LIVE_NODES = 4000, LIVE_MS = 8000, FIRST_MS = 1500, EACH_MS = 400, LEAST_MS = 60;

function pack(r) {
  return {
    ok: r.ok, proven: r.proven, ms: r.ms, nodes: r.nodes,
    P: { S: r.P.S, end: r.P.end, ovens: r.P.ovens, now: r.P.now },
    dishes: r.active.map((d) => ({ index: d.index, name: d.name, serve: d.serve, hold: d.hold, steps: d.steps, started: d.progress ? d.progress.length : 0 })),
    chosen: r.best ? r.best.chosen.map((o) => ({ dropped: !!o.dropped, d: o.d, h: o.h, steps: o.steps, ranges: o.ranges, widen: o.widen ?? [] })) : null,
    why: r.best ? r.best.why : null,
    sched: r.best ? r.best.sched.map((runs) => runs.map(({ from, to, temp, fresh, on, was }) => ({ from, to, temp, ...(fresh ? { fresh, was } : {}), ...(on ? { on } : {}) }))) : null,
  };
}
self.onmessage = (e) => {
  const m = e.data;
  try {
    if (m.live) {
      const t0 = Date.now();
      let first = true;
      const at = (shift) => {
        const left = Math.max(LEAST_MS, LIVE_MS - (Date.now() - t0));
        const timeMs = Math.min(left, first ? FIRST_MS : EACH_MS);
        first = false;
        const p = liveProblem(m.live, m.now, shift), r = solve(p, { nodeLimit: LIVE_NODES, timeMs });
        r.lateAhead = p.lateAhead;
        return r;
      };
      const one = (c) => (c ? { shift: c.shift, plan: { ...pack(c.r), lateAhead: c.r.lateAhead } } : null);
      if (m.only !== undefined) {
        const r = at(m.only);
        self.postMessage({ id: m.id, keep: null, all: null, best: r.ok ? one({ shift: m.only, r }) : null });
      } else {
        const { keep, best, all } = replan(m.live, m.now, at);
        self.postMessage({ id: m.id, keep: one(keep), best: one(best), all: one(all) });
      }
    } else self.postMessage({ id: m.id, result: pack(solve(m.problem, { timeMs: m.timeMs, nodeLimit: m.nodeLimit })) });
  } catch (err) {
    self.postMessage({ id: m.id, result: { error: String(err && err.message || err) }, error: String(err && err.message || err) });
  }
};
