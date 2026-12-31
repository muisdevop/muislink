'use strict';
// Browser and Node share the exact packet codec. Serialize open() calls per session.
const MUISLinkWire = (() => {
  const abc = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
  const enc = new TextEncoder(), dec = new TextDecoder('utf-8', {fatal:true});
  const bytes = s => enc.encode(s);
  function invite() { return [...crypto.getRandomValues(new Uint8Array(20))].map(v=>abc[v&31]).join(''); }
  function normalize(s) {
    const key=s.toUpperCase().replace(/[\s-]/g,'').replace(/O/g,'0').replace(/[IL]/g,'1');
    if(key.length!==20 || [...key].some(c=>!abc.includes(c))) throw Error('Enter all 20 characters of the invite.');
    return key;
  }
  async function session(raw,host) {
    const code=normalize(raw), api=crypto.subtle;
    // The v1 room and key labels are protocol constants shared with older clients.
    const salt=new Uint8Array(await api.digest('SHA-256',bytes('Reach/v1/room/'+code)));
    const room=[...salt].map(n=>n.toString(16).padStart(2,'0')).join('');
    const base=await api.importKey('raw',bytes(code),'HKDF',false,['deriveKey']);
    const derive=direction=>api.deriveKey({name:'HKDF',hash:'SHA-256',salt,info:bytes('Reach/v1/'+direction)},base,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
    const [send,recv]=await Promise.all([derive(host?'host':'viewer'),derive(host?'viewer':'host')]);
    let counter=0,last=0;
    async function seal(kind,body) {
      if(!Number.isInteger(kind)||kind<1||kind>4||counter>=0xffffffff) throw Error('Invalid packet');
      const data=kind===2?body:bytes(JSON.stringify(body));
      if(!(data instanceof Uint8Array)||data.length>2097152-33) throw Error('Invalid packet size');
      const out=new Uint8Array(33+data.length);
      out[0]=kind;new DataView(out.buffer).setUint32(1,++counter);crypto.getRandomValues(out.subarray(5,17));
      out.set(new Uint8Array(await api.encrypt({name:'AES-GCM',iv:out.subarray(5,17),additionalData:out.subarray(0,5)},send,data)),17);
      return out;
    }
    async function open(buffer) {
      const b=new Uint8Array(buffer);
      if(b.length<33||b.length>2097152||b[0]<1||b[0]>4) throw Error('Invalid packet');
      const seq=new DataView(b.buffer,b.byteOffset).getUint32(1);
      if(seq<=last) throw Error('Unexpected sequence');
      const body=await api.decrypt({name:'AES-GCM',iv:b.subarray(5,17),additionalData:b.subarray(0,5)},recv,b.subarray(17));
      last=seq;
      return [b[0],b[0]===2?new Uint8Array(body):JSON.parse(dec.decode(body))];
    }
    return {room,seal,open};
  }
  return {invite,normalize,session};
})();
if(typeof module!=='undefined')module.exports=MUISLinkWire;
