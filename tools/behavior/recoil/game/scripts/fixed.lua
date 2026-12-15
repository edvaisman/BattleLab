-- SPDX-License-Identifier: MIT
-- Translation cost control. Retain the actor and its model, omit joint updates.
function script.Create()
  Spring.SetUnitRulesParam(unitID,"pose",0,{public=true})
end
function script.Killed() return 0 end
