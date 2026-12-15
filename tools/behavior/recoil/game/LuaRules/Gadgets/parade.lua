-- SPDX-License-Identifier: MIT
-- An unobstructed, no-interaction translation. Native control over pathing,
-- speed, model pose, collision and the actual stop point is retained.
function gadget:GetInfo()
  return {name="Common translation",desc="BattleLab scale test",author="BattleLab",layer=11,enabled=true}
end
if not gadgetHandler:IsSyncedCode() then return false end
local plan = VFS.Include("courtdata.lua").parade
if not plan then return false end
local actors={}
local function map(x) return 1536+x*.8 end
local function unmap(x) return math.floor((x-1536)*1.25+.5) end
local function emit(msg) Spring.Echo("BLP "..msg) end

function gadget:GameStart()
  for _,g in ipairs(plan.groups) do
    for i=g.start+1,g.start+g.count do
      local pos=plan.points[i]
      local x,z=map(pos[1]),map(pos[2])
      local id=Spring.CreateUnit("foot",x,Spring.GetGroundHeight(x,z),z,2,g.side)
      assert(id,"Could not create actor "..i)
      assert(not actors[i] and Spring.GetUnitTeam(id)==g.side,"Changed faction or order")
      actors[i]=id
    end
  end
end
local function positions(tag)
  assert(#actors==plan.count and #Spring.GetAllUnits()==plan.count,"Wrong population")
  local chunk={}
  for i,id in ipairs(actors) do
    local x,_,z=Spring.GetUnitPosition(id)
    assert(x and Spring.GetUnitRulesParam(id,"pose")~=nil,"Missing pose")
    chunk[#chunk+1]=unmap(x)..","..unmap(z)
    if #chunk==32 or i==#actors then
      emit(tag.." "..(i-#chunk).." "..table.concat(chunk," "))
      chunk={}
    end
  end
end
function gadget:GameFrame(f)
  if f==0 then
    positions("P0")
    emit("BEGIN "..#actors)
    for i,id in ipairs(actors) do
      local pos=plan.points[i]
      local x,z=map(pos[1]),map(pos[2]-320)
      Spring.GiveOrderToUnit(id,CMD.MOVE,{x,Spring.GetGroundHeight(x,z),z},{})
    end
  elseif f==360 then
    emit("END "..#actors)
    positions("P1")
    emit("DONE "..#actors)
    Spring.GameOver({})
  end
end
