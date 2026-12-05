'use strict';
// Rasterize the repository's simple geometric SVG mark without an image service,
// font dependency or platform-specific converter. The SVG remains the source.
const fs=require('node:fs'),path=require('node:path'),zlib=require('node:zlib');
function chunk(type,data){const name=Buffer.from(type),length=Buffer.alloc(4),checksum=Buffer.alloc(4);length.writeUInt32BE(data.length);checksum.writeUInt32BE(zlib.crc32(Buffer.concat([name,data])));return Buffer.concat([length,name,data,checksum]);}
function generate(source,directory){
 const svg=fs.readFileSync(source,'utf8'),rectangles=[...svg.matchAll(/<rect\s+([^>]+)\/>/g)].map(m=>{const a=Object.fromEntries([...m[1].matchAll(/(\w+)="([^"]+)"/g)].map(x=>[x[1],x[2]]));if(!/^#[a-f\d]{6}$/i.test(a.fill))throw Error('Icon needs an explicit RGB fill');return {...Object.fromEntries(['x','y','width','height','rx'].map(k=>[k,Number(a[k]||0)])),color:[1,3,5].map(n=>parseInt(a.fill.slice(n,n+2),16))};});
 if(rectangles.length!==4||!svg.includes('viewBox="0 0 512 512"'))throw Error('Unexpected icon geometry');fs.mkdirSync(directory,{recursive:true});
 for(const size of [32,48,64,128,256,512]){const pixels=Buffer.alloc(size*(1+size*4));for(let y=0;y<size;y++)for(let x=0;x<size;x++){const px=(x+.5)*512/size,py=(y+.5)*512/size;let color=null;for(const r of rectangles){if(px<r.x||px>=r.x+r.width||py<r.y||py>=r.y+r.height)continue;const cx=Math.max(r.x+r.rx,Math.min(px,r.x+r.width-r.rx)),cy=Math.max(r.y+r.rx,Math.min(py,r.y+r.height-r.rx));if(r.rx&&((px-cx)**2+(py-cy)**2>r.rx**2))continue;color=r.color;}if(color){const offset=y*(1+size*4)+1+x*4;pixels.set([...color,255],offset);}}const header=Buffer.alloc(13);header.writeUInt32BE(size,0);header.writeUInt32BE(size,4);header[8]=8;header[9]=6;fs.writeFileSync(path.join(directory,size+'x'+size+'.png'),Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',header),chunk('IDAT',zlib.deflateSync(pixels)),chunk('IEND',Buffer.alloc(0))]));}
 return directory;
}
module.exports={generate};
