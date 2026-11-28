'use strict';
// Electron accepts exactly one privileged-scheme registration before app ready.
function registerAppSchemes(protocol){protocol.registerSchemesAsPrivileged([require('../vision/sandbox.cjs').SCHEME,require('../cowork/media.cjs').SCHEME,require('../chat/pdf-sandbox.cjs').SCHEME]);}
module.exports={registerAppSchemes};
