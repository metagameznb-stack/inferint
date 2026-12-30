"use strict";
// Pairs src/sources/sqldb.cjs: read-only SQLite/CSV indexing into the shared
// vault item shape (id/ref/title/text/properties).
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {indexSqlite,indexCsv,parseCsv}=require('../src/sources/sqldb.cjs');
const SEP=' \u001f '; // sqldb joins column values with space-UNIT_SEP-space

test('parseCsv handles quotes, escaped quotes, CRLF and blank lines',()=>{
	assert.deepEqual(parseCsv('a,b\r\n1,2\r\n'),[['a','b'],['1','2']]);
	assert.deepEqual(parseCsv('"a,1",b'),[['a,1','b']]);
	assert.deepEqual(parseCsv('"say ""hi""",x'),[['say "hi"','x']]);
	assert.deepEqual(parseCsv('a,b\n\n1,2\n'),[['a','b'],['1','2']]);
	assert.deepEqual(parseCsv('a,b\n1,2'),[['a','b'],['1','2']]); // no trailing newline
	assert.deepEqual(parseCsv(''),[]);
	assert.deepEqual(parseCsv('\n\n'),[]);
});

test('indexCsv maps header rows to properties with the vault item shape',()=>{
	const dir=fs.mkdtempSync(path.join(os.tmpdir(),'inferint-sqldb-'));
	try{
		const file=path.join(dir,'catalog.csv');
		fs.writeFileSync(file,'name,sku,val\nWidget,W-1,7\n');
		const out=indexCsv(file);
		assert.equal(out.kind,'csv');
		assert.equal(out.root,file);
		assert.equal(out.count,1);
		const item=out.items[0];
		assert.equal(item.id,'csv#0');
		assert.equal(item.ref,'csv://catalog.csv/0');
		assert.equal(item.title,'Widget');
		assert.deepEqual(item.properties,{name:'Widget',sku:'W-1',val:'7'});
		assert.equal(item.text,'Widget'+SEP+'W-1'+SEP+'7');
		fs.writeFileSync(path.join(dir,'empty.csv'),'');
		const empty=indexCsv(path.join(dir,'empty.csv'));
		assert.equal(empty.count,0);
		assert.deepEqual(empty.items,[]);
		// label falls back to title, then the first column
		fs.writeFileSync(path.join(dir,'t.csv'),'title,x\nT-1,2\n');
		assert.equal(indexCsv(path.join(dir,'t.csv')).items[0].title,'T-1');
		fs.writeFileSync(path.join(dir,'n.csv'),'x,y\n,\n'); // empty first value falls through to row label
		assert.equal(indexCsv(path.join(dir,'n.csv')).items[0].title,'row 0');
	}finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('indexSqlite reads every table read-only into the shared item shape',()=>{
	const dir=fs.mkdtempSync(path.join(os.tmpdir(),'inferint-sqldb-'));
	try{
		const file=path.join(dir,'shop.db');
		const {DatabaseSync}=require('node:sqlite');
		const db=new DatabaseSync(file);
		db.exec('CREATE TABLE items(id INTEGER, name TEXT); CREATE TABLE notes(body TEXT);');
		const ins=db.prepare('INSERT INTO items VALUES (?,?)');
		ins.run(1,'Alpha');
		ins.run(2,'Beta');
		db.prepare('INSERT INTO notes VALUES (?)').run('hello');
		db.close();
		const out=indexSqlite(file);
		assert.equal(out.kind,'sqlite');
		assert.equal(out.root,file);
		assert.equal(out.count,3);
		const first=out.items.find(i=>i.id==='items#0');
		assert.equal(first.ref,'sqlite://shop.db/items/0');
		assert.equal(first.title,'Alpha');
		assert.deepEqual(first.properties,{id:1,name:'Alpha'});
		assert.equal(first.text,'1'+SEP+'Alpha');
		const note=out.items.find(i=>i.ref==='sqlite://shop.db/notes/0');
		assert.equal(note.title,'notes[0]'); // no name/title/sku -> table fallback
		assert.equal(indexSqlite(file,{table:'items'}).count,2);
		assert.throws(()=>indexSqlite(path.join(dir,'missing.db')));
	}finally{fs.rmSync(dir,{recursive:true,force:true});}
});