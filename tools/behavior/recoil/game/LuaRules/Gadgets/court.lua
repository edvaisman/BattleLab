-- SPDX-License-Identifier: MIT
-- Standard game-level commands only. No MoveCtrl, position correction, custom
-- navigation, patched engine or injected unit motion between observations.
function gadget:GetInfo()
  return {name="Lantern Court",desc="BattleLab paired trial",author="BattleLab",layer=10,enabled=true}
end
if not gadgetHandler:IsSyncedCode() then return false end
local cfg = VFS.Include("courtdata.lua")
if cfg.parade or cfg.passage then return false end
local game = cfg.game
local rules = VFS.Include("policy.lua")
local state = rules.start(game)
local units, goals, gate, rig = {}, {}, nil, {}
local output = cfg.trace
local function toSpring(x)
  return 1536+x*0.8
end
local function fromSpring(x)
  return math.floor((x-1536)*1.25+0.5)
end
local function emit(line)
  if output then Spring.Echo("BLAB "..line) end
end
local function spawn(name,x,z,heading,side)
  local u,v=toSpring(x),toSpring(z)
  local id=Spring.CreateUnit(name,u,Spring.GetGroundHeight(u,v),v,heading,side)
  assert(id,"Spawn failed: "..name)
  local a,_,b=Spring.GetUnitPosition(id)
  assert(math.abs(fromSpring(a)-x)<=1 and math.abs(fromSpring(b)-z)<=1,
         "Shifted spawn "..name.." "..fromSpring(a)..","..fromSpring(b).." expected "..x..","..z)
  return id
end

function gadget:GameStart()
  assert(Game.mapSizeX==3072 and Game.mapSizeZ==3072,"Incorrect map")
  local segments=0
  for i,w in ipairs(game.walls) do
    local missing=(game.mode=="open" and i<=9) or (i==5 and game.unlock==0)
    if not missing then
      local id=spawn("wall"..math.floor(w.w/10),w.x,w.z,0,Spring.GetGaiaTeamID())
      Spring.SetUnitNeutral(id,true)
      Spring.SetUnitNoSelect(id,true)
      segments=segments+1
      if i==5 then gate=id end
    end
  end
  for i,a in ipairs(game.actors) do
    local foot=game.groups[a.group+1].role=="guard"
    local id=spawn(foot and "foot" or "rider",a.x,a.z,a.side==0 and 2 or 0,a.side)
    units[i]=id
    local parts=Spring.GetUnitPieceMap(id)
    rig[i]={parts[foot and "legl" or "hoof0"],parts.ward,parts.armr}
    assert(rig[i][1] and rig[i][2] and rig[i][3],"Missing articulated piece")
    Spring.SetUnitNoSelect(id,true)
  end
  emit("START "..#units.." "..segments.." "..game.seed.." "..game.mode)
end

local function order(i,x,z,t)
  if game.unlock>0 and t==game.unlock and cfg.delay>0 then return end
  local previous=goals[i]
  if previous and previous.x==x and previous.z==z then return end
  goals[i]={x=x,z=z}
  local u,v=toSpring(x),toSpring(z)
  Spring.GiveOrderToUnit(units[i], CMD.MOVE, {u,Spring.GetGroundHeight(u,v),v},{})
end

local function sample(t)
  local positions,chunk={},{}
  for i,id in ipairs(units) do
    local x,_,z=Spring.GetUnitPosition(id)
    local fx,_,fz=Spring.GetUnitDirection(id)
    local los=Spring.GetUnitLosState(id,1-game.actors[i].side)
    local p={x=fromSpring(x),z=fromSpring(z),
             fx=math.floor(100*fx+0.5),fz=math.floor(100*fz+0.5),
             seen=(los and los.los) or false}
    positions[i]=p
    if output then
      local pose=Spring.GetUnitRulesParam(id,"pose")
      -- Query actual model-space matrices as well as the pose flags.
      local stride={Spring.GetUnitPieceMatrix(id,rig[i][1])}
      local panel={Spring.GetUnitPieceMatrix(id,rig[i][2])}
      local arm={Spring.GetUnitPieceMatrix(id,rig[i][3])}
      chunk[#chunk+1]=table.concat({p.x,p.z,p.fx,p.fz,p.seen and 1 or 0,pose or -1,
                   math.floor(100*stride[7]+0.5),math.floor(100*panel[1]+0.5),
                   math.floor(100*arm[7]+0.5)},",")
      if #chunk==12 or i==#units then
        emit("P "..t.." "..(i-#chunk).." "..table.concat(chunk," "))
        chunk={}
      end
    end
  end
  return positions
end

function gadget:GameFrame(frame)
  -- A topology edit and the first orders that depend on it must not share
  -- a frame. Delay the handoff only. All actor movement is still native.
  if cfg.delay>0 and cfg.delay<6 and game.unlock>0 and frame==game.unlock*6+cfg.delay then
    for i,a in ipairs(game.actors) do
      local intent=state.intents[a.group+1]
      order(i,intent.x+a.dx,intent.z+a.dz,game.unlock+1)
    end
  end
  if state.victor>=0 or frame%6~=0 then return end
  local t=frame/6
  if t==game.unlock and gate then
    Spring.DestroyUnit(gate,false,true)
    gate=nil
  end
  local positions=sample(t)
  rules.observeFrame(game,state,positions)
  for i,a in ipairs(game.actors) do
    local intent=state.intents[a.group+1]
    order(i,intent.x+a.dx,intent.z+a.dz,t)
    local p=state.players[i]
    Spring.SetUnitRulesParam(units[i],"ward",p.ward and 1 or 0,{public=true})
    Spring.SetUnitRulesParam(units[i],"flash",p.flash>t and 1 or 0,{public=true})
    Spring.SetUnitRulesParam(units[i],"dim",p.dim>t and 1 or 0,{public=true})
  end
  if output then
    local events={}
    for _,e in ipairs(state.events) do
      events[#events+1]=e.kind..","..e.who..","..e.other
      if #events==16 then emit("E "..t.." "..table.concat(events," "));events={} end
    end
    if #events>0 then emit("E "..t.." "..table.concat(events," ")) end
    local commands={}
    for _,g in ipairs(state.intents) do commands[#commands+1]=g.kind..","..g.x..","..g.z end
    emit("T "..table.concat({t,state.score[1],state.score[2],state.presence[1],state.presence[2],
                            state.victor,table.concat(commands," ")}," "))
  end
  Spring.SetGameRulesParam("blue",state.score[1])
  Spring.SetGameRulesParam("red",state.score[2])
  Spring.SetGameRulesParam("decision",state.victor)
  Spring.SetGameRulesParam("gate",gate and 1 or 0)
  if not output then
    Spring.SetGameRulesParam("insideBlue",state.presence[1])
    Spring.SetGameRulesParam("insideRed",state.presence[2])
    Spring.SetGameRulesParam("tick",t)
  end
  if state.victor>=0 then
    emit("DONE "..t.." "..state.victor)
    if state.victor==2 then Spring.GameOver({}) else Spring.GameOver({state.victor}) end
  end
end
