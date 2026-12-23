"""Apply the recorded Team 1 insertions only inside a separate, empty detached checkout."""

from pathlib import Path
from subprocess import check_output, run
import argparse
import json
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from prepare_bridge import (
    require,
    ORIGINAL,
    ORIGINAL_STATE,
    RECURRENT_STATE,
    RECURRENT_BRAIN,
    BRAIN,
    SRC,
    FIELD,
    generate,
)

ROOT = Path(__file__).resolve().parents[3]
HERE = Path(__file__).resolve().parent
SHA = "f1aeaf24ea50c949024e9e1385f35ab86f03f80493ede3611c4f6442d9bb8331"
HARNESS = "6bc43019a2a481d933691e2aad0398e1bcf916396341bf9807211f7716254813"


def change(text, before, after):
    if text.count(before) != 1:
        raise ValueError("Unexpected source text")
    return text.replace(before, after)


def generate_t1(target):
    source = require((target / FIELD / "tactics.ts").read_bytes(), ORIGINAL)
    require((target / FIELD / "fieldState.ts").read_bytes(), ORIGINAL_STATE)
    state = require(generate(target, True)[1], RECURRENT_STATE)
    rows = source.decode().splitlines(keepends=True)
    for i, j, insert in reversed(json.loads((HERE / "t1-edits.json").read_bytes())):
        rows[i:j] = [insert]
    full = require("".join(rows).encode(), SHA).decode()
    harness = require((HERE / "t1Harness.ts.in").read_bytes(), HARNESS).decode()
    # The return count includes branches long before _ubPick. Measure adoption
    # independently at entry to adoptTactic, and recovery on later ticks.
    text = change(
        full,
        "export function planTactic(",
        """type ProbeMode = 'submitted' | 'blind' | 'clean' | 'recover' | 'courseOnly' | 'stationOnly' | 'partial';
type Probe = (kind: string, unit: number, tick: number, detail: string) => void;
let measure: Probe | undefined;
let variant: ProbeMode = 'submitted';
export function setTeamOneProbe(mode: ProbeMode, callback?: Probe) {
  variant = mode;
  measure = callback;
}
export function planTactic(w: BattleSimulation,s: MissionState,m: Mission,f: Group,o: Observation): Tactic {
  const task=localPlan(w,s,m,f,o);
  measure?.('proposed',f.index,w.tick,task.order);
  return task;
}
function localPlan(""",
    )
    # Allow the hypothetical planner to operate on a private field and
    # local command history. course(), screen() and usefulGround() cache
    # choices on s.groups[f.index].field and may record a command note.
    # Restoring only the two stats counters still changes gameplay.
    text = change(
        text,
        "  const _ubStock = (): Tactic => {",
        "  const _ubStock = (s: MissionState, v: FieldGroup): Tactic => {",
    )
    text = change(text, "  return _ubFinish(_ubStock());", "  return _ubFinish(_ubStock(s,v));")
    text = change(
        text,
        "    const picked = _ubPick();\n    if (isT1DiagEnabled()) {",
        """    const picked = _ubPick();
    measure?.('inferred',f.index,tick,picked.order);
    if (isT1DiagEnabled() && variant!=='blind') {
      const turns=v.stats.turns, edgeMoves=v.stats.edgeMoves;
      const originalCourse=v.clearLeg, originalStation=v.station;
      const originalNote=s.command!.history.at(-1);""",
    )
    text = change(
        text,
        "      const stk = _ubStock();",
        """
      const detach=variant!=='submitted';
      const candidate=detach?{...v,stats:{...v.stats}}:v;
      const scratch=detach?{...s,groups:s.groups.slice(),
        command:{...s.command!,history:s.command!.history.slice()}}:s;
      if(detach) scratch.groups[f.index]={...g,field:candidate};
      const stk=_ubStock(scratch,candidate);
      if(candidate.clearLeg!==originalCourse)
        measure?.('course',f.index,tick,stk.order);
      if(candidate.station!==originalStation)
        measure?.('station',f.index,tick,stk.order);
      if(scratch.command!.history.at(-1)!==originalNote)
        measure?.('note',f.index,tick,stk.order);
      if(candidate.stats.turns!==turns || candidate.stats.edgeMoves!==edgeMoves)
        measure?.('observerWrite',f.index,tick,stk.order);
      // Deliberate negative controls, confined to the detached study.
      if(variant==='partial'||variant==='courseOnly') v.clearLeg=candidate.clearLeg;
      if(variant==='partial'||variant==='stationOnly'){
        v.station=candidate.station;
        v.stats.stations=candidate.stats.stations;
        const h=s.command!.history;
        if(h.at(-1)!==scratch.command!.history.at(-1))
          h.splice(0,h.length,...scratch.command!.history);
      }""",
    )
    text = change(
        text,
        "      recordT1Counterfactual(stk.order, stk.reason, picked.order, a.task);",
        """      recordT1Counterfactual(stk.order, stk.reason, picked.order, a.task);
      if (stk.order==='recover' && picked.order!=='recover') {
        measure?.('disagreement',f.index,tick,picked.order);
        if (variant==='recover') {
          measure?.('replacement', f.index, tick, picked.order);
          return _ubFinish(stk);
        }
      }""",
    )
    text = change(
        text,
        "  if (g.intent !== p.order || g.lock) {",
        """  measure?.((g.intent !== p.order || g.lock)?'rejected':old===p.order?'stayed':'switched',
    f.index,w.tick,p.order);
  if (g.intent !== p.order || g.lock) {""",
    )
    # A potentially absent mounted contact and a nullable player lock are
    # type corrections. The truth tests in the submitted implementation stand.
    text = change(
        text,
        "recordT1Accept(f.armyId, g.lock, false, false)",
        "recordT1Accept(f.armyId, !!g.lock, false, false)",
    )
    for unused in ("  UNIT_ACTIONS,", "  pushUnitLog,", "  type UnitAction,"):
        text = change(text, unused + "\n", "")
    result = {"fieldState.ts": state, "tactics.ts": text.encode(), "t1Harness.ts": harness.encode()}
    for name, key in [("unitBrain.ts", BRAIN), ("unitBrainV2.ts", RECURRENT_BRAIN)]:
        raw = require((target / SRC / (name + ".in")).read_bytes(), key)
        result[name] = raw.replace(b"  mounted: boolean;", b"  mounted: boolean | undefined;")
    return result


def prepare(path):
    target = path.resolve()
    if path.is_symlink() or target == ROOT or ROOT in target.parents or Path.cwd().resolve() != ROOT:
        raise ValueError("Specify a detached sibling directory from the repository root")
    if not target.exists():
        run(["git", "worktree", "add", "--detach", str(target), "HEAD"], check=True)

    def git(*args):
        return check_output(["git", *args], text=True, cwd=target).strip()

    if (
        Path(git("rev-parse", "--show-toplevel")).resolve() != target
        or git("branch", "--show-current")
        or git("status", "--porcelain")
        or Path(target / git("rev-parse", "--git-common-dir")).resolve()
        != Path(check_output(["git", "rev-parse", "--git-common-dir"], text=True).strip()).resolve()
    ):
        raise ValueError("Use a clean detached worktree of this repository")
    data = generate_t1(target)
    for name, raw in data.items():
        (target / FIELD / name).write_bytes(raw)
    dest = target / HERE.relative_to(ROOT) / "worker.ts"
    dest.parent.mkdir(exist_ok=True, parents=True)
    dest.open("xb").write((HERE / "worker.ts.in").read_bytes())
    print("Reconstructed and instrumented", SHA, target)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("target", type=Path)
    prepare(ap.parse_args().target)
