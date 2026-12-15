-- SPDX-License-Identifier: MIT
-- A fixed-duration queue exercise. Both engines receive the same geometry
-- and formation slots. All physical execution here belongs to Recoil.
function gadget:GetInfo()
  return {name="Large passage",desc="BattleLab entry exercise",author="BattleLab",layer=12,enabled=true}
end
if not gadgetHandler:IsSyncedCode() or not VFS.FileExists("wide.lua") then return false end
local plan = VFS.Include("courtdata.lua").passage
local monitor = VFS.FileExists("monitor.lua") and VFS.Include("monitor.lua")
local refresh = VFS.FileExists("refresh.lua")
assert(plan,"Missing exercise")
local actors,doors={},{}
local function map(x) return 3072+x*.8 end
local function unmap(x) return math.floor((x-3072)*1.25+.5) end
local function emit(msg) Spring.Echo("BLC "..msg) end
local function place(name,x,z,side,heading)
  local u,v=map(x),map(z)
  local id=Spring.CreateUnit(name,u,Spring.GetGroundHeight(u,v),v,heading,side)
  assert(id,"Missing "..name)
  local a,_,b=Spring.GetUnitPosition(id)
  assert(unmap(a)==x and unmap(b)==z,"Spawn shifted for "..name)
  return id
end

function gadget:GameStart()
  assert(Game.mapSizeX==6144 and Game.mapSizeZ==6144,"Incorrect large map")
  local segments=0
  local function wall(w,x,z)
    local id=place("wall"..w,x,z,Spring.GetGaiaTeamID(),0)
    Spring.SetUnitNeutral(id,true)
    Spring.SetUnitNoSelect(id,true)
    segments=segments+1
    return id
  end
  for i=1,9 do
    local a,b=plan.walls[i],plan.walls[i+1]
    if plan.face~="open" then
      doors[i]=wall(b-a,(a+b)*5,-180)
    end
    wall(b-a,(a+b)*5,-2620)
  end
  for _,x in ipairs({-2660,2660}) do
    for z=-2400,-400,400 do wall(4,x,z) end
  end
  for _,g in ipairs(plan.groups) do
    for i=g.start+1,g.start+g.count do
      local pos=plan.points[i]
      actors[i]=place("foot",pos[1],pos[2],g.side,2)
    end
  end
  emit("START "..#actors.." "..plan.face.." "..segments)
end

local function sample(t)
  local n=plan.count/2
  assert(Spring.GetTeamUnitCount(0)==n and Spring.GetTeamUnitCount(1)==n,"Population changed")
  if t==0 then n=plan.count end
  local chunk={}
  for i=1,n do
    local x,_,z=Spring.GetUnitPosition(actors[i])
    assert(x,"Missing actor")
    chunk[#chunk+1]=unmap(x)..","..unmap(z)
    if #chunk==32 or i==n then
      emit("P "..t.." "..(i-#chunk).." "..table.concat(chunk," "))
      chunk={}
    end
  end
end
local function move(i)
  local pos=plan.points[i]
  local x,z=map(pos[1]),map(pos[2]-plan.delta)
  Spring.GiveOrderToUnit(actors[i],CMD.MOVE,{x,Spring.GetGroundHeight(x,z),z},{})
end

function gadget:GameFrame(f)
  if monitor then monitor(actors,plan,f) end
  if f%30==0 then
    sample(f/30)
    if plan.face=="timed" then
      if f==plan.gateAt*30 then Spring.DestroyUnit(doors[5],false,true) end
      if f==plan.secondAt*30 then Spring.DestroyUnit(doors[6],false,true) end
      if refresh and f==3000 then
        local sent=0
        for i=1,plan.count/2 do
          local x,_,z=Spring.GetUnitPosition(actors[i])
          local p=plan.points[i]
          local dx,dz=unmap(x)-p[1],unmap(z)-p[2]+plan.delta
          if dx*dx+dz*dz>900 then
            move(i)
            sent=sent+1
          end
        end
        Spring.Echo("BLR "..sent)
      end
    end
    if f==plan.duration*30 then
      emit("DONE "..#actors)
      Spring.GameOver({})
    end
  elseif f==plan.gateAt*30+1 then
    for i=1,plan.count/2 do move(i) end
  end
end
