-- SPDX-License-Identifier: MIT
local l,r = piece("legl","legr")
local left,right = piece("arml","armr")
local hips,ward,light = piece("hips","ward","light")
local mounted = UnitDef.name == "rider"
local hooves, neck
if mounted then
  hooves = {piece("hoof0","hoof1","hoof2","hoof3")}
  neck = piece("bridle")
end
local function animate()
  local phase = 1
  local previous = -1
  while true do
    local vx,_,vz = Spring.GetUnitVelocity(unitID)
    local speed = math.sqrt(vx*vx+vz*vz)
    local stride = math.min(1, speed*1.35)
    local guard = Spring.GetUnitRulesParam(unitID,"ward")==1
    local bright = Spring.GetUnitRulesParam(unitID,"flash")==1
    local swing = stride*phase
    if mounted then
      for i,p in ipairs(hooves) do
        Turn(p,x_axis,((i==2 or i==3) and -1 or 1)*swing*0.52, 7)
      end
      Turn(neck, x_axis, 0.16+swing*0.12, 2)
      Turn(l,x_axis,0.4,3); Turn(r,x_axis,0.4,3)
    else
      Turn(l,x_axis,swing*0.58,6); Turn(r,x_axis,-swing*0.58,6)
    end
    Move(hips,y_axis,phase==1 and stride*0.42 or 0,5)
    Turn(left,x_axis,guard and -1.22 or -swing*0.52,6)
    Turn(right,x_axis,bright and -1.65 or swing*0.52,6)
    Turn(ward,y_axis,guard and 0.26 or 1.12,8)
    Move(ward,x_axis,guard and 2.1 or 0,12)
    if mounted then Hide(ward) end
    if bright then Show(light) else Hide(light) end
    local action = (stride>0.12 and 1 or 0)+(guard and 2 or 0)+(bright and 4 or 0)
    if previous~=action then
      Spring.SetUnitRulesParam(unitID,"pose",action,{public=true})
      previous=action
    end
    phase = -phase
    Sleep(mounted and 150 or 195)
  end
end
function script.Create() StartThread(animate) end
function script.Killed() return 0 end
