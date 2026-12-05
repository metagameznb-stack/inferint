'use strict';
// CI must fail if the native prerequisites disappear, rather than turning tests
// into successful skips. This does not certify physical desktop permissions.
const {execFileSync}=require('node:child_process'),{helperPath}=require('../src/execution/native-runner.cjs');
const probe=JSON.parse(execFileSync(helperPath(),['probe'],{encoding:'utf8',windowsHide:true}));
if(probe.elevated!==false)throw Error('Run the platform suite as a standard user');
if(process.platform==='linux'){execFileSync('systemctl',['--user','show-environment'],{stdio:'ignore'});execFileSync('systemd-run',['--user','--wait','--collect','--quiet','--property=MemoryMax=268435456','--property=MemorySwapMax=0','--property=TasksMax=64','/usr/bin/true'],{stdio:'inherit'});}
execFileSync(process.execPath,['scripts/check-platform-parity.cjs'],{stdio:'inherit'});
// Bound simultaneous native servers and filesystem fixtures on small CI hosts.
execFileSync(process.execPath,['--test','--test-concurrency=4','test/*.test.cjs'],{stdio:'inherit',windowsHide:true});
