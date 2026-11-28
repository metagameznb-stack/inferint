const fs=require('node:fs');
function edit(file,changes){let code=fs.readFileSync(file,'utf8');for(const [before,after]of changes){if(!code.includes(before))throw Error('Missing anchor: '+file+' '+before);code=code.replace(before,after);}fs.writeFileSync(file,code);}
edit('src/main.cjs',[
 ['const home=notificationProfileFromArgs',"const brandCompat=require('./brand-compat.cjs');brandCompat.environment(process.env);\nconst home=notificationProfileFromArgs"],
 ["process.env.INFERINT_DATA_DIR||path.join(path.dirname(app.getPath('exe')),'inferint-data')","brandCompat.dataHome(app.getPath('exe'),process.env.INFERINT_DATA_DIR)"],
 ["const shortcut=path.join(app.getPath('appData'),'Microsoft','Windows','Start Menu','Programs','Inferint task notifications.lnk');", "const shortcut=path.join(app.getPath('appData'),'Microsoft','Windows','Start Menu','Programs','Inferint task notifications.lnk');"],
 ["'inferint-session']}]", "'inferint-session',brandCompat.previous+'-session']}]"]
]);
edit('src/tasks/attention.cjs',[["function notificationProfileFromArgs(args){","function notificationProfileFromArgs(args){args=require('../brand-compat.cjs').profileArgs(args);"]]);
edit('src/repositories/service.cjs',[
 ["const digest=b=>","const legacy=require('../brand-compat.cjs');\nconst digest=b=>"],
 ["r.branch!=='inferint/task-'+r.id","(r.branch!=='inferint/task-'+r.id&&r.branch!==legacy.taskBranch+r.id)"],
 ["const expected=path.join(path.dirname(r.baseRoot),'.inferint-worktrees',r.id)","const expected=path.join(path.dirname(r.baseRoot),r.branch===legacy.taskBranch+r.id?legacy.worktrees:'.inferint-worktrees',r.id)"]
]);
edit('src/native/WorkerHost.cs',[["^Inferint[.]Run[.][a-f0-9]{32}$","^(?:Inferint|Harbor)[.]Run[.][a-f0-9]{32}$"]]);
edit('src/native/WorkerAccounts.cs',[
 ['if(account!="InferintW_"+id.Substring(0,10)||AccountComment(account)!="Inferint scoped worker "+id)', 'if(!((account=="InferintW_"+id.Substring(0,10)&&AccountComment(account)=="Inferint scoped worker "+id)||(account=="HarborW_"+id.Substring(0,10)&&AccountComment(account)=="Harbor scoped worker "+id)))'],
 ['string binary=Path.Combine(S(profile,"runtime"),"InferintWorker.exe");PROCESSINFO child;', 'string binary=Path.Combine(S(profile,"runtime"),"InferintWorker.exe");if(!File.Exists(binary))binary=Path.Combine(S(profile,"runtime"),"HarborWorker.exe");PROCESSINFO child;']
]);
edit('README.md',[["Inferint is a working name.","Inferint is the project and application name."],["dist-0.6.0/","dist-0.21.0/"]]);
