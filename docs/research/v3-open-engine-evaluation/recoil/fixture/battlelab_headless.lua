-- SPDX-License-Identifier: GPL-2.0-or-later
function widget:GetInfo()
  return {name='BattleLab headless runner',desc='Bounded research fixture',author='BattleLab research',license='GPL-2.0-or-later',layer=1000,enabled=true}
end
function widget:Initialize()
  Spring.SendCommands('setmaxspeed 30','setminspeed 30','hideinterface')
end
function widget:GameSetup(state,ready,playerStates) return true,true end
function widget:GameOver() Spring.SendCommands('quitforce') end
