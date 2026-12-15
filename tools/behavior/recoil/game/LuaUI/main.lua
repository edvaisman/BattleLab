-- SPDX-License-Identifier: MIT
local cfg = VFS.Include("courtdata.lua")
local match = cfg.game
if cfg.trace then
  Spring.SendCommands("setmaxspeed 100","setminspeed 100")
elseif cfg.renderCheck then
  local speed=cfg.capture and "5" or "12"
  Spring.SendCommands("setmaxspeed "..speed,"setminspeed "..speed)
end
function GameSetup() return true,true end
function GameOver() if cfg.trace then Spring.SendCommands("quitforce") end end
if cfg.trace then return end

local cameras={
  overview={1260,1880,.28},
  gate={1392,322,.88},
  court={1104,290,1.01},
}
local function camera(name)
  local c=cameras[name]
  Spring.SetCameraState({name="ta",mode=1,px=1536,py=10,pz=c[1],
                         height=c[2],angle=c[3],flipped=-1},cfg.capture and 0 or .4)
end
function GameStart() camera("overview") end
function KeyPress(key)
  if key==114 or key==51 then camera("overview"); return true end
  if key==49 then camera("gate"); return true end
  if key==50 then camera("court"); return true end
  if key==32 then Spring.SendCommands("pause"); return true end
  if key==113 then Spring.SendCommands("quitforce"); return true end
end

-- These rings read the synced activity state. They never influence orders.
function DrawWorld()
  gl.Color(1,.84,.45,.94)
  gl.LineWidth(2)
  gl.DrawGroundCircle(1536,10,1104,128,96)
  for _,id in ipairs(Spring.GetVisibleUnits(-1,nil,false)) do
    local x,y,z=Spring.GetUnitPosition(id)
    if x then
      if Spring.GetUnitRulesParam(id,"dim")==1 then
        gl.Color(.18,.14,.2,.72)
        gl.DrawGroundCircle(x,y,z,10,16)
      elseif Spring.GetUnitRulesParam(id,"flash")==1 then
        gl.Color(1,.96,.64,1)
        gl.DrawGroundCircle(x,y,z,10,16)
      end
    end
  end
  gl.Color(1,1,1,1)
  gl.LineWidth(1)
end

local result={"Visitors take the court","Garrison holds","Draw"}
local function read(key) return Spring.GetGameRulesParam(key) or 0 end
local function score(key) return string.format("%.1f s",read(key)/5) end
local renders, maxFoot, maxRide, maxWall = 0,0,0,0
local shot=0
local function verify(w,h,winner)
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
  if cfg.capture then
    local t=Spring.GetGameFrame()
    if shot==0 and t>100 and foot==24 and ride==24 then
      assert(gl.SaveImage(0,0,w,h,"overview.png"))
      shot=1
    elseif shot==1 and t>270 then
      camera("gate")
      shot=2
    elseif shot==2 and t>395 then
      assert(gl.SaveImage(0,0,w,h,"gate.png"))
      shot=3
    elseif shot==3 and t>570 then
      camera("court")
      shot=4
    elseif shot==4 and t>760 then
      assert(gl.SaveImage(0,0,w,h,"court.png"))
      shot=5
    end
  end
  if winner>=0 then
    local spec,full=Spring.GetSpectatingState()
    local ok=spec and full and renders>2 and maxRide==24 and maxFoot==24 and maxWall>=21
    Spring.Echo(table.concat({"BLVIEW",ok and "DRAWN" or "INCOMPLETE",w,h,renders,
                maxFoot,maxRide,maxWall,tostring(spec),tostring(full),winner,shot}," "))
    Spring.SendCommands("quitforce")
  end
end

function DrawScreen()
  local w,h=Spring.GetViewGeometry()
  local cx=w*.5
  local winner=Spring.GetGameRulesParam("decision") or -1
  local status=read("gate")==1 and "closed" or "open"
  local title="LANTERN COURT    /    "..match.mode.."    /    "..match.seed
  local t=read("tick")/5
  gl.Color(.035,.067,.11,.9)
  gl.Rect(cx-310,h-96,cx+310,h-9)
  gl.Rect(cx-315,10,cx+315,42)
  gl.Color(1,.86,.58,1)
  gl.Text(winner>=0 and result[winner+1] or title,cx,h-33,17,"oc")
  gl.Color(.45,.79,1,1)
  gl.Text("Visitors   "..score("blue"),cx-289,h-60,18,"o")
  gl.Text(read("insideBlue").." eligible inside",cx-289,h-81,13,"o")
  gl.Color(1,.7,.58,1)
  gl.Text("Garrison   "..score("red"),cx+289,h-60,18,"or")
  gl.Text(read("insideRed").." eligible inside",cx+289,h-81,13,"or")
  gl.Color(1,1,1,1)
  gl.Text(string.format("%.1f s    /    Gate %s",t,status),cx,h-59,15,"oc")
  local goal=t<20 and "Scoring begins at 20 s" or "Lead in the circle for 12 s"
  gl.Text(goal,cx,h-81,13,"oc")
  gl.Text("Space   Pause       1   Gate       2   Court       R   Overview       Wheel   Zoom       Q   Exit",
          cx,20,14,"oc")
  if cfg.renderCheck then verify(w,h,winner) end
end
