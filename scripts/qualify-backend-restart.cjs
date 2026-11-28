'use strict';
// Reuse only the private native-provider destination created by the reproduction lab.
const path=require('node:path'),IO=require('../src/deployment/io.cjs'),P=require('../src/deployment/providers.cjs');
async function main(){
 const root=path.resolve(__dirname,'..'),lab=path.resolve(process.env.INFERINT_REPRODUCTION_LAB||path.join(root,'.cache/backend-reproduction')),destination=path.join(lab,'destination');
 const marker=await IO.json(path.join(destination,'installation.json'));
 if(marker.schema!=='inferint.installation/1'||!marker.current)throw Error('Private reproduction destination is not installed');
 const stateFile=IO.inside(destination,marker.current.data+'/state.json'),state=await IO.json(stateFile);
 if(state.deployment?.root!==destination||state.profiles.length!==1||state.profiles[0].runnerKind!=='lmstudio')throw Error('Unexpected private reproduction profile');
 const platform=new(require('../src/platform.cjs').PlatformAdapter)(),checks=[];
 await require('../src/deployment/startup.cjs').start({store:{state},platform,startRunner:profile=>{checks.push(P.verifyRunner(profile,{platform,signal:AbortSignal.timeout(240000)}));}});
 const results=await Promise.all(checks);
 if(results.length!==1||results.some(result=>!result.inference||!result.settingsVerified))throw Error('Private backend restart did not verify');
 IO.atomic(path.join(lab,'restart-qualification.json'),{passed:true,scope:'Deployed profile restart through common startup admission and native model/settings verification; no desktop UI',results});
 console.log(JSON.stringify({passed:true,results}));
}
main().catch(error=>{console.error(error);process.exitCode=1;});
