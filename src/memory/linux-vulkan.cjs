'use strict';
// Keep only placement evidence. Native logs can include private file names.
function placement(stream){
 let pending='',device=false,layers=0;
 function line(text){
  if(/using device Vulkan0 \(AMD Radeon [^)]*GFX1151\b/i.test(text))device=true;
  const match=/offloaded (\d+)\/(\d+) layers to GPU/.exec(text);
  if(match)layers=match[1]===match[2]?Number(match[1]):0;
 }
 stream.setEncoding('utf8');
 stream.on('data',chunk=>{
  const lines=(pending+chunk).split('\n');
  pending=lines.pop().slice(-1024);
  for(const text of lines)line(text);
 });
 return ()=>{if(!device||!layers)throw Error('Qwen could not confirm full AMD GFX1151 Vulkan0 offload. No CPU fallback was used.');return {device:'Vulkan0',architecture:'GFX1151',layers};};
}
function environment(source){
 return Object.fromEntries(Object.entries(source).filter(([name])=>! /^(?:LLAMA_|GGML_|VK_|LD_|MESA_|RADV_|DRI_PRIME)/.test(name)));
}
module.exports={placement,environment};
