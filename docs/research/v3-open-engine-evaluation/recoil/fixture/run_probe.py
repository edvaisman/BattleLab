#!/usr/bin/env python3
"""Run only a local headless fixture; does not patch the native engine.
Requires the pinned engine, example mod and map recorded in README.
"""
import hashlib,json,math,pathlib,re,shutil,statistics,subprocess,sys,time
base=pathlib.Path(sys.argv[1]).resolve()
fixture=pathlib.Path(__file__).resolve().parent
engine=base/'engine'
game=engine/'games/RecoilExampleMod.sdd'
shutil.copy2(fixture/'battlelab_probe.lua',game/'LuaRules/Gadgets/battlelab_probe.lua')
shutil.copy2(fixture/'battlelab_headless.lua',game/'LuaUI/Widgets/battlelab_headless.lua')
results=[]
for iteration in range(2):
    run=base/f'run-{iteration}'
    run.mkdir(exist_ok=True)
    config=run/'research.cfg'
    config.write_text('Sound = 0\nHeadless = 1\nLuaUI = 1\nWorkerThreadCount = 1\n')
    cmd=[str(engine/'spring-headless'),'--isolation','--isolation-dir',str(engine),'--write-dir',str(run),'--config',str(config),'--only-local',str(fixture/'startscript.txt')]
    start=time.monotonic()
    try:
        p=subprocess.run(cmd,cwd=engine,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True,timeout=80)
        out=p.stdout; code=p.returncode
    except subprocess.TimeoutExpired as e:
        out=e.stdout or b''
        if isinstance(out,bytes):out=out.decode(errors='replace')
        code='timeout'
    (run/'console.log').write_text(out)
    probe=[line[line.index('BLPROBE_'):] for line in out.splitlines() if 'BLPROBE_' in line]
    (run/'probe.log').write_text('\n'.join(probe)+'\n')
    states=[line for line in probe if line.startswith('BLPROBE_STATE ')]
    row={'iteration':iteration,'exit_code':code,'wall_seconds':round(time.monotonic()-start,3),'completed':any(line.startswith('BLPROBE_DONE 1800') for line in probe),'state_rows':len(states),'selected_state_sha256':hashlib.sha256('\n'.join(states).encode()).hexdigest(),'los_observed':sorted(set(line.split()[-1] for line in probe if line.startswith('BLPROBE_LOS '))),'missing_rows':sum(line.startswith('BLPROBE_MISSING') for line in probe)}
    samples=[]
    for line in states:
        fields=line.split()
        frame,unit=int(fields[1]),int(fields[2])
        x,y,z,health,gx,gz=map(float,fields[3:])
        samples.append({'frame':frame,'unit':unit,'x':x,'z':z,'health':health,'distance_to_goal':math.hypot(x-gx,z-gz)})
    goal_samples={}
    for frame in (0,120,150,300,600,870,900,1200,1800):
        selected=[s for s in samples if s['frame']==frame]
        if selected:
            goal_samples[frame]={'count':len(selected),'mean_distance':round(statistics.mean(s['distance_to_goal'] for s in selected),3),'max_distance':round(max(s['distance_to_goal'] for s in selected),3),'near_goal_80':sum(s['distance_to_goal']<80 for s in selected)}
    row['goal_samples_engine_units']=goal_samples
    row['first_visible_frame']=next((int(line.split()[1]) for line in probe if line.startswith('BLPROBE_LOS ') and line.split()[-1]=='true'),None)
    row['finite_sampled_numbers']=all(math.isfinite(s[k]) for s in samples for k in ('x','z','health','distance_to_goal'))
    row['all_sampled_health_unchanged']=all(s['health']==1100 for s in samples)
    warnings=[line for line in out.splitlines() if 'Warning:' in line or 'Error:' in line]
    (run/'warnings.log').write_text('\n'.join(warnings)+'\n')
    row['warning_and_error_log_lines']=len(warnings)
    results.append(row)
    print(json.dumps(row),flush=True)
    if not row['completed']:
        print('\n'.join(out.splitlines()[-35:]),flush=True)
        break
summary={'engine':'Recoil2026.09.03','fixture':'24 moving stock Duron robots, one stationary enemy; 60 simulation seconds; move, interrupt, return; fire disabled','runs':results,'selected_state_equal':len(results)==2 and results[0]['selected_state_sha256']==results[1]['selected_state_sha256'],'limits':['Does not test historical doctrine, combat, browser display, or cross-platform determinism.','No engine source changes; local game fixture additions only.','Timing includes startup and artificial game-speed cap; not a performance comparison.']}
(base/'result.json').write_text(json.dumps(summary,indent=2)+'\n')
