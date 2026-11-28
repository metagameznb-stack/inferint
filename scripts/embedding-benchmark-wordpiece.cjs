'use strict';
// CPU shipment prototype: no Python/Rust tokenizer runtime is needed for these
// uncased BERT models. Corpus-wide equivalence is checked against HF tokenizers.
const fs=require('node:fs');
class WordPiece {
 constructor(file){const spec=JSON.parse(fs.readFileSync(file,'utf8'));this.vocab=spec.model.vocab;this.unk=this.vocab[spec.model.unk_token];this.max=spec.model.max_input_chars_per_word||100;}
 encode(input){let cleaned='';for(const ch of input){const n=ch.codePointAt(0);if(n===0||n===0xfffd)continue;if(/[\t\n\r]/.test(ch)||/\p{Zs}/u.test(ch)){cleaned+=' ';continue;}if(/[\p{Cc}\p{Cf}]/u.test(ch))continue;const chinese=(n>=0x4e00&&n<=0x9fff)||(n>=0x3400&&n<=0x4dbf)||(n>=0x20000&&n<=0x2a6df)||(n>=0x2a700&&n<=0x2b73f)||(n>=0x2b740&&n<=0x2b81f)||(n>=0x2b820&&n<=0x2ceaf)||(n>=0xf900&&n<=0xfaff)||(n>=0x2f800&&n<=0x2fa1f);cleaned+=chinese?' '+ch+' ':ch;}
  const normalized=cleaned.toLowerCase().normalize('NFD').replace(/\p{Mn}/gu,''),tokens=[];for(const word of normalized.match(/[^\s\p{P}]+|\p{P}/gu)||[]){let piece='',parts=[];for(const ch of word){const n=ch.codePointAt(0),punct=(n>=33&&n<=47)||(n>=58&&n<=64)||(n>=91&&n<=96)||(n>=123&&n<=126);if(punct){if(piece)parts.push(piece);parts.push(ch);piece='';}else piece+=ch;}if(piece)parts.push(piece);for(const part of parts){const chars=[...part];if(chars.length>this.max){tokens.push(this.unk);continue;}let start=0,sub=[];while(start<chars.length){let end=chars.length,id;while(end>start){id=this.vocab[(start?'##':'')+chars.slice(start,end).join('')];if(id!==undefined)break;end--;}if(id===undefined){sub=[this.unk];break;}sub.push(id);start=end;}tokens.push(...sub);}}
  return tokens;
 }
}
module.exports={WordPiece};
if(require.main===module){const tokenizer=new WordPiece(process.argv[2]);let raw='';process.stdin.on('data',part=>raw+=part);process.stdin.on('end',()=>process.stdout.write(JSON.stringify(JSON.parse(raw).map(text=>tokenizer.encode(text)))));}
