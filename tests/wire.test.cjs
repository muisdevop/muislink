const test=require('node:test'), assert=require('node:assert/strict'), wire=require('../client/wire.js');
test('invite validation, normalization and direction separation',async()=>{
 const code=wire.invite();assert.equal(code.length,20);assert.equal(wire.normalize(code.toLowerCase().match(/.{4}/g).join('-')),code);assert.throws(()=>wire.normalize('abc'));
 const a=await wire.session(code,true),b=await wire.session(code,false),other=await wire.session(wire.invite(),false);
 assert.equal(a.room,b.room);assert.equal(a.room.length,64);assert.notEqual(a.room,other.room);
 const msg={op:'approve',access:'private test content'},packet=await a.seal(1,msg);
 assert.ok(!Buffer.from(packet).includes('private test content'));await assert.rejects(a.open(packet));await assert.rejects(other.open(packet));
 const corrupt=packet.slice();corrupt[20]^=8;await assert.rejects(b.open(corrupt));const header=packet.slice();header[0]=3;await assert.rejects(b.open(header));
 assert.deepEqual(await b.open(packet),[1,msg]);await assert.rejects(b.open(packet));assert.deepEqual(await a.open(await b.seal(3,{x:1})),[3,{x:1}]);
 const frame=crypto.getRandomValues(new Uint8Array(1024));assert.deepEqual(await b.open(await a.seal(2,frame)),[2,frame]);
 await assert.rejects(a.seal(2,new Uint8Array(2097152)));await assert.rejects(b.open(new Uint8Array(30)));
});
