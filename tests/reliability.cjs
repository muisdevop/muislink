'use strict';
// Node 22+. node tests/reliability.cjs path/to/server.exe
// Loopback only. Simulate a proxy with a 60-second idle timeout.
const net = require('node:net');
const {once} = require('node:events');
const {local, soak} = require('./soak.cjs');

async function throughProxy(url) {
  const sockets = new Set();
  let idleDrops = 0;
  const proxy = net.createServer(client => {
    const server = net.connect(Number(new URL(url).port), '127.0.0.1');
    const close = () => { client.destroy(); server.destroy(); };
    for (const s of [client, server]) {
      sockets.add(s);
      s.on('error', close);
      s.on('close', () => { sockets.delete(s); close(); });
    }
    server.setTimeout(60000, () => { idleDrops++; close(); });
    client.pipe(server).pipe(client);
  });
  proxy.listen(0, '127.0.0.1');
  await once(proxy, 'listening');
  try {
    await soak(`ws://127.0.0.1:${proxy.address().port}/v1`, 90000);
    console.log({idleDrops});
    if (idleDrops) process.exitCode = 1;
  } finally {
    for (const s of sockets) s.destroy();
    await new Promise(resolve => proxy.close(resolve));
  }
}
local(process.argv[2], throughProxy).catch(() => {
  console.error('Local reliability setup failed');
  process.exitCode = 1;
});
