'use strict';
const {cppClass}=require('./portfolio-cpp.cjs'),{nativeClass}=require('./portfolio-native.cjs');
class Router{
 constructor(ctx,OwnedActor){const Cpp=cppClass(OwnedActor),Native=nativeClass(OwnedActor);this.store=ctx.store;this.legacy=new OwnedActor(ctx);this.adapters={'llama.cpp':new Cpp(ctx),ollama:new Native(ctx,'ollama'),lmstudio:new Native(ctx,'lmstudio')};}
 get assertClaim(){return this.fence;}
 set assertClaim(fn){this.fence=fn;for(const a of [...Object.values(this.adapters),this.legacy])a.assertClaim=fn;}
 adapter(t){if(t.baseline&&!t.program)return this.legacy;const kind=t.program?.kind||t.baseline?.kind||t.kind||this.store.state.connections.find(c=>c.base===t.base)?.kind,a=this.adapters[kind];if(!a)throw Error('optimization_server_unmapped');return a;}
 resolve(t,o){return this.adapter(t).resolve(t,o);}
 plan(c,p){return this.adapter(c).plan(c,p);}
 reserve(r){return this.adapter(r).reserve(r);}
 profile(r){return this.adapter(r).profile(r);}
 apply(r,p,o){return this.adapter(r).apply(r,p,o);}
 restore(r){return this.adapter(r).restore(r);}
 bounds(c,r){return this.adapter(r).bounds(c,r);}
 proposedBounds(c,p,r){const a=this.adapter(r);return a.proposedBounds?a.proposedBounds(c,p,r):a.bound(c,p,r,false);}
 coverage(c,r,samples){return this.adapter(r).coverage(c,r,samples);}
 disable(r){return this.adapter(r).disable(r);}
 interrupted(r){return this.adapter(r).interrupted(r);}
 acknowledge(r){return this.adapter(r).acknowledge(r);}
 verified(r,c){return this.adapter(r).verified(r,c);}
}
module.exports={Router};
