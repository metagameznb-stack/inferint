'use strict';
class MotionResources{
 constructor({idle,host,onError=()=>{}}){Object.assign(this,{idle,host,onError});this.sourceId=null;this.busy=false;}
 check(p){if(!p||Object.keys(p).some(k=>k!=='sourceId')||!/^([a-f0-9]{32})$/.test(p.sourceId))throw Error('Invalid motion resource owner');}
 active(p){this.check(p);this.idle.active('motion-detector');this.sourceId=p.sourceId;this.busy=true;return {active:true};}
 ready(p){this.check(p);if(p.sourceId!==this.sourceId)throw Error('Motion resource selection changed');this.busy=false;this.idle.idle('motion-detector',{owner:'vision',label:'Motion object detector · CPU',isBusy:()=>this.busy,unload:()=>{const sourceId=this.sourceId;this.sourceId=null;Promise.resolve(this.host({method:'motionUnload',sourceId})).catch(this.onError);}});return {idle:true};}
 closed(p){this.check(p);if(this.sourceId===p.sourceId){this.sourceId=null;this.busy=false;this.idle.active('motion-detector');}return {closed:true};}
}
module.exports={MotionResources};
