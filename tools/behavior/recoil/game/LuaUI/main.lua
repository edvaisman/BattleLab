-- SPDX-License-Identifier: MIT
local cfg = VFS.Include("courtdata.lua")
local match = cfg.game
if cfg.trace then
  Spring.SendCommands("setmaxspeed 100","setminspeed 100")
elseif cfg.renderCheck then
  Spring.SendCommands("setmaxspeed 12","setminspeed 12")
end
function GameSetup() return true,true end
function GameOver() if cfg.trace then Spring.SendCommands("quitforce") end end
if cfg.trace then return end

local function resetCamera()
  Spring.SetCameraState({name="ta",mode=1,px=1536,py=10,pz=1260,
                         height=1880,angle=0.28,flipped=-1},0.4)
end
function GameStart() resetCamera() end
function KeyPress(key)
  if key==114 then resetCamera(); return true end
  if key==32 then Spring.SendCommands("pause"); return true end
  if key==113 then Spring.SendCommands("quitforce"); return true end
end
local result={"Visitors take the court","Garrison holds","Draw"}
local function score(key) return string.format("%.1f s",(Spring.GetGameRulesParam(key) or 0)/5) end
local renders, maxFoot, maxRide, maxWall = 0,0,0,0
function DrawScreen()
  local w,h=Spring.GetViewGeometry()
  local winner=Spring.GetGameRulesParam("decision") or -1
  local title="LANTERN COURT    /    "..match.mode.."    /    seed "..match.seed
  local status=Spring.GetGameRulesParam("gate")==1 and "Closed" or "Open"
  gl.Color(.035,.067,.11,.87)
  gl.Rect(w*.5-295,h-87,w*.5+295,h-9)
  gl.Rect(w*.5-300,10,w*.5+300,42)
  gl.Color(1,.86,.58,1)
  gl.Text(winner>=0 and result[winner+1] or title,w*.5,h-35,17,"oc")
  gl.Color(.45,.79,1,1)
  gl.Text("Visitors  "..score("blue"),w*.5-270,h-66,19,"o")
  gl.Color(1,.7,.58,1)
  gl.Text("Garrison  "..score("red"),w*.5+270,h-66,19,"or")
  gl.Color(1,1,1,1)
  gl.Text("Gate  "..status,w*.5,h-65,14,"oc")
  gl.Text("Space  Pause      R  Center view      Wheel  Zoom      Q  Exit",w*.5,20,15,"oc")
  if cfg.renderCheck then
    local foot,ride,wall=0,0,0
    for _,id in ipairs(Spring.GetVisibleUnits(-1,nil,false)) do
      local name=UnitDefs[Spring.GetUnitDefID(id)].name
      if name=="foot" then foot=foot+1
      elseif name=="rider" then ride=ride+1
      else wall=wall+1 end
    end
    renders=renders+1
    maxFoot=math.max(maxFoot,foot)
    maxRide=math.max(maxRide,ride)
    maxWall=math.max(maxWall,wall)
    if winner>=0 then
      local spec,full=Spring.GetSpectatingState()
      local ok=spec and full and renders>2 and maxRide==24 and maxFoot==24 and maxWall>=21
      Spring.Echo(table.concat({"BLVIEW",ok and "DRAWN" or "INCOMPLETE",w,h,renders,
                  maxFoot,maxRide,maxWall,tostring(spec),tostring(full),winner}," "))
      Spring.SendCommands("quitforce")
    end
  end
end
