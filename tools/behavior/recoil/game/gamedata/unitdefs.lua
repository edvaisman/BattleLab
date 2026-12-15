-- SPDX-License-Identifier: MIT
local defs = {}
local wide = VFS.FileExists("wide.lua")
local fixed = VFS.FileExists("fixed-pose.lua")
for _,name in ipairs({"foot","rider"}) do
  local speed = name=="foot" and 32 or 52
  defs[name]={
    name=name, objectName=name..".s3o", script=fixed and "fixed.lua" or "pose.lua", canMove=true, canAttack=false,
    canPatrol=true, movementclass="KBOT", footprintX=1, footprintZ=1,
    speed=speed, turnRate=2100, acceleration=0.7, brakeRate=1.1, turnInPlace=true,
    power=1, health=100, mass=120, sightDistance=272, noAutoFire=true, upright=true,
    collisionVolumeType="CylY", collisionVolumeScales="11 15 11", category="MOBILE",
  }
end
for _,w in ipairs(wide and {58,60,4} or {22,24,4}) do
  local d = w==4 and (wide and 40 or 16) or 4
  local key="wall"..w
  defs[key]={
    name="Court wall", objectName=key..".s3o", script="wall.lua", blocking=true,
    canMove=false, canAttack=false, yardmap=string.rep("c", w*d/4),
    levelGround=false, footprintX=w/2, footprintZ=d/2, power=1, health=10000, mass=10000,
    sightDistance=0, collisionVolumeType="Box", collisionVolumeScales=(w*8).." 18 "..(d*8)
  }
end
return defs
