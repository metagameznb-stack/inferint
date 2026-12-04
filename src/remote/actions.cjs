'use strict';
// Explicit contract inventory; new preload methods never acquire portal access.
const {descriptors,describe,portalNames}=require('../contracts/actions.cjs');
const ALLOWED=new Set(portalNames),GROUPS={};
for(const name of portalNames){const d=describe(name);(GROUPS[d.group]||=[]).push(name);}
module.exports={GROUPS,ALLOWED,describe,permits:name=>typeof name==='string'&&ALLOWED.has(name),read:name=>descriptors.get(name)?.classification==='read',stream:name=>descriptors.get(name)?.classification==='stream'};
