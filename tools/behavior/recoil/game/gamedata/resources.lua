-- SPDX-License-Identifier: MIT
-- Keep the pinned engine's built-in resources. Its legacy fallback references
-- scar BMPs, whereas the distributed bitmap pack provides TGA files.
assert(VFS.BASE, "Engine base content is required")
local resources = VFS.Include("gamedata/resources.lua", nil, VFS.BASE)
resources.graphics.scars = {"scars/scar1.tga", "scars/scar2.tga"}
return resources
