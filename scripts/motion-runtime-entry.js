import * as tf from '@tensorflow/tfjs-core';
import '@tensorflow/tfjs-backend-cpu';
import {setWasmPaths,setThreadsCount} from '@tensorflow/tfjs-backend-wasm';
import * as coco from '@tensorflow-models/coco-ssd';
let model=null,pending=null;
globalThis.MotionDetector={
 async load(){if(model)return {backend:tf.getBackend(),...tf.memory()};if(!pending)pending=(async()=>{setThreadsCount(1);setWasmPaths('/motion-assets/');await tf.setBackend('wasm');await tf.ready();model=await coco.load({base:'lite_mobilenet_v2',modelUrl:'/motion-assets/model.json'});return {backend:tf.getBackend(),...tf.memory()};})().catch(error=>{pending=null;throw error;});return pending;},
 async detect(canvas){await this.load();return model.detect(canvas,20,0.55);},
 dispose(){model?.dispose();model=null;pending=null;return {unloaded:true,...tf.memory()};},
 memory(){return {backend:tf.getBackend(),...tf.memory()};}
};
