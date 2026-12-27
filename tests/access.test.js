import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { request } from 'node:http';
import { randomBytes } from 'node:crypto';
import { createApi } from '../server/api.js';
import { withAccess } from '../server/access.js';
import { openDatabase } from '../server/database.js';
import { createHttpServer, publicEndpoint } from '../server/http.js';

const external = 'https://dispatch.example.test';

async function fixture(t) {
  const db = openDatabase(':memory:');
  const handle = withAccess(createApi(db), db.accounts);
  const server = createHttpServer(handle, publicEndpoint(external));
  server.listen(0, '127.0.0.1');
  await once(server,'listening');
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    db.close();
  });
  const port = server.address().port;
  const local = 'http://127.0.0.1:' + port;
  function send(route, body, cookie, shared = false, extra = {}) {
    const headers = {
      Origin: shared ? external : local,
      ...(shared ? { Host: new URL(external).host, 'X-Forwarded-Proto': 'https' } : {}),
      ...(cookie ? {Cookie:cookie} : {}),
      'Content-Type': 'application/json', ...extra
    };
    return new Promise((resolve, reject) => {
      const req = request({
        host:'127.0.0.1', port, path:'/api/' + route, method:body ? 'POST' : 'GET', headers
      }, res => {
        const chunks = [];
        res.on('data',chunk => chunks.push(chunk));
        res.on('end',()=> {
          const header = res.headers['set-cookie']?.[0];
          resolve({ status:res.statusCode, header, cookie:header?.split(';')[0],
            result: JSON.parse(Buffer.concat(chunks).toString()) });
        });
      });
      req.on('error',reject);
      req.end(body ? JSON.stringify(body) : undefined);
    });
  }
  return {db,send};
}

test('team mode gates every shift endpoint and attributes edits to the session', async t=>{
  const {db,send}=await fixture(t);
  const owner={username:'owner',password:randomBytes(24).toString('hex')};
  const member={username:'member',password:randomBytes(24).toString('hex')};
  const row=db.list()[0];
  const path='shifts/'+row.id;
  assert.equal((await send('shifts')).status,200);
  assert.equal((await send('shifts',undefined,null,true)).status,403);
  assert.equal((await send('auth/setup',owner,null,true)).status,403);
  const created=await send('auth/setup',owner);
  assert.equal(created.status,200);
  assert.equal(created.result.user.role,'owner');
  assert.deepEqual(Object.keys(created.result),['user']);
  assert.match(created.header,/HttpOnly; SameSite=Strict/);
  for(const [route,body] of [['shifts'],[path],[path+'/activity'],['shifts',{name:'x'}],[path,{revision:1,command:{op:'reset'}}]]) {
    assert.equal((await send(route,body)).status,401);
  }
  assert.equal((await send('auth/setup',owner)).status,403);
  const invited=await send('auth/invite',{},created.cookie);
  const joined=await send('auth/join',{...member,code:invited.result.code},null,true);
  assert.equal(joined.status,200);
  assert.match(joined.header,/^__Host-porsi=.*; Secure; Path=\/; HttpOnly; SameSite=Strict/);
  assert.equal((await send('shifts',undefined,joined.cookie,true)).status,200);
  assert.equal((await send('auth/invite',{},joined.cookie,true)).status,403);
  const command={op:'cancel',id:'cancelled',target:'raka'};
  assert.equal((await send(path,{revision:1,command},joined.cookie,true)).status,200);
  const activity=await send(path+'/activity',undefined,created.cookie);
  assert.equal(activity.result.entries[0].username,'member');
  assert.equal(activity.result.entries[0].action,'cancel');
  assert.equal((await send('auth/revoke',{memberId:joined.result.user.id},created.cookie)).status,200);
  assert.equal((await send(path,undefined,joined.cookie,true)).status,401);
  const logout=await send('auth/logout',{},created.cookie);
  assert.match(logout.header,/Max-Age=0/);
  assert.equal((await send(path,undefined,created.cookie)).status,401);
});

test('the optional HTTPS gateway enforces one origin and the request budget',async t=>{
  const {db,send}=await fixture(t);
  for(const origin of ['http://example.test','https://example.test/path','https://user@example.test','https://localhost']) {
    assert.throws(()=>publicEndpoint(origin));
  }
  assert.equal(publicEndpoint(''),null);
  assert.equal((await send('shifts',undefined,null,true,{'X-Forwarded-Proto':'http'})).status,403);
  assert.equal((await send('shifts',undefined,null,false,{'X-Forwarded-For':'192.0.2.5'})).status,403);
  assert.equal((await send('shifts',undefined,null,true,{Origin:'https://other.example.test'})).status,403);
  assert.equal((await send('shifts',undefined,null,true,{Host:'other.example.test'})).status,403);
  assert.equal(db.accounts.enabled(),false);
  for(let i=0;i<9;i++){
    const response=await send('auth/login',{username:'example',password:'invalid'});
    assert.equal(response.status,i===8?429:401);
  }
});
