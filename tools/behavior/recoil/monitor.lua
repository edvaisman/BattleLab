-- SPDX-License-Identifier: MIT
-- Read-only high-frequency repeat of passage.lua. Emit both endpoints of
-- every step across a face's centerline, including its infinite extension.
local ax,az={},{}
local steps,events=0,0
local function fixed(x)
  return math.floor((x-3072)*1250+0.5)
end
local function crossed(a,b,c)
  return (a<c)~=(b<c)
end
return function(actors,plan,f)
  assert(f==steps,"Missing native crossing sample")
  steps=steps+1
  local movers=plan.count/2
  for i=1,movers do
    local u,_,v=Spring.GetUnitPosition(actors[i])
    assert(u,"Actor missing")
    local x,z=fixed(u),fixed(v)
    if f>0 then
      local x0,z0=ax[i],az[i]
      if crossed(z0,z,-180000) or crossed(z0,z,-2620000)
          or crossed(x0,x,-2660000) or crossed(x0,x,2660000) then
        Spring.Echo(string.format("BLX %d %d %d %d %d %d",f,i-1,x0,z0,x,z))
        events=events+1
      end
    end
    ax[i],az[i]=x,z
  end
  if f==plan.duration*30 then
    Spring.Echo(string.format("BLX END %d %d %d",steps,events,movers))
  end
end
