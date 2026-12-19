import test from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import {createUserApi} from '../lib/user-api.js';

test('personal API key stays in the server AES-GCM vault and can be reused without returning it to the client',async()=>{
  const db=new Database(':memory:');
  const secret='fixture-user-api-secret-1234567890';
  const config={jwtSecret:'fixture-jwt-secret-for-user-api-tests-'.repeat(2),frontendUrl:'https://pongy.example'};
  const calls=[];
  const fetchImpl=async(url,options)=>{
    calls.push({url,headers:options.headers});
    return Response.json({data:[{id:'gpt-fixture',owned_by:'Fixture Lab'},{id:'gpt-next',owned_by:'Fixture Lab'}]});
  };
  const api=createUserApi({db,config,fetchImpl,now:()=>1700000000000});
  try{
    const first=await api.set(42,{provider:'openai',model:'gpt-fixture',key:secret,consent:true});
    assert.equal(first.connected,true);
    assert.equal(first.provider,'openai');
    assert.equal(first.model,'gpt-fixture');
    assert(!JSON.stringify(first).includes(secret),'status exposed the API key');
    const sealed=api.exportSealed(42);
    assert.equal(typeof sealed,'string');
    assert(!sealed.includes(secret),'sealed record contains plaintext');
    const stored=api.read(42);
    assert.equal(stored.key,secret,'server vault could not decrypt its own value');
    const models=await api.modelsForUser(42,'openai');
    assert.deepEqual(models.map(item=>item.id),['gpt-fixture','gpt-next']);
    assert.equal(calls.at(-1).headers.Authorization,'Bearer '+secret,'server did not use the saved credential');

    const updated=await api.set(42,{provider:'openai',model:'gpt-next',key:'',consent:true});
    assert.equal(updated.model,'gpt-next');
    assert.equal(api.read(42).key,secret,'blank key should preserve the saved key for the same provider');
    assert(!JSON.stringify(updated).includes(secret));

    await assert.rejects(
      api.set(42,{provider:'groq',model:'gpt-fixture',key:'',consent:true}),
      error=>error.code==='USER_API_INVALID',
      'switching provider without a new key must not reuse a different provider credential'
    );
    await assert.rejects(
      api.modelsForUser(42,'groq'),
      error=>error.code==='USER_API_KEY_REQUIRED',
    );
    api.remove(42);
    assert.deepEqual(api.status(42),{connected:false});
    assert.equal(api.exportSealed(42),null);
  }finally{db.close();}
});
