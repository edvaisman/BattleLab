-- SPDX-License-Identifier: GPL-2.0-or-later
-- Research-only game gadget. Runs on an unmodified Recoil engine.
-- Generic robots test mechanics; they are not historical unit models.
function gadget:GetInfo()
  return {name='BattleLab research probe',desc='Bounded movement and LOS probe',author='BattleLab research',license='GPL-2.0-or-later',layer=1000,enabled=true}
end
if not gadgetHandler:IsSyncedCode() then return false end
local units, origins, goals = {}, {}, {}
local enemy
local function orderPhase(phase)
  for i,id in ipairs(units) do
    local o=origins[i]
    local x,z
    if phase==1 then x,z=o[1]+950,o[2]
    elseif phase==2 then x,z=o[1]+750,o[2]-300
    else x,z=o[1],o[2] end
    goals[i]={x,z}
    Spring.GiveOrderToUnit(id,CMD.MOVE,{x,Spring.GetGroundHeight(x,z),z},{})
  end
  Spring.Echo('BLPROBE_ORDER '..Spring.GetGameFrame()..' '..phase)
end
function gadget:GameStart()
  for _,id in ipairs(Spring.GetAllUnits()) do Spring.DestroyUnit(id,false,true) end
  for i=1,24 do
    local x=450+((i-1)%6)*44
    local z=1700+math.floor((i-1)/6)*44
    local id=Spring.CreateUnit('duron',x,Spring.GetGroundHeight(x,z),z,1,0)
    assert(id,'fixture spawn failed')
    units[#units+1]=id; origins[#origins+1]={x,z}; goals[#goals+1]={x,z}
    Spring.GiveOrderToUnit(id,CMD.FIRE_STATE,{0},{})
  end
  enemy=Spring.CreateUnit('duron',1500,Spring.GetGroundHeight(1500,2050),2050,3,1)
  assert(enemy,'enemy fixture spawn failed')
  Spring.GiveOrderToUnit(enemy,CMD.FIRE_STATE,{0},{})
  Spring.Echo('BLPROBE_START '..#units..' '..Game.mapSizeX..' '..Game.mapSizeZ)
end
function gadget:GameFrame(frame)
  if frame==30 then orderPhase(1) end
  if frame==150 then orderPhase(2) end
  if frame==900 then orderPhase(3) end
  if frame%30==0 then
    local los=Spring.GetUnitLosState(enemy,0)
    Spring.Echo('BLPROBE_LOS '..frame..' '..tostring(los and los.los or false))
    for i,id in ipairs(units) do
      local x,y,z=Spring.GetUnitPosition(id)
      if x then
        local h=Spring.GetUnitHealth(id)
        Spring.Echo(string.format('BLPROBE_STATE %d %d %.6f %.6f %.6f %.6f %.6f %.6f',frame,i,x,y,z,h or -1,goals[i][1],goals[i][2]))
      else Spring.Echo('BLPROBE_MISSING '..frame..' '..i) end
    end
  end
  if frame==1800 then
    Spring.Echo('BLPROBE_DONE '..frame)
    Spring.GameOver({0})
  end
end
