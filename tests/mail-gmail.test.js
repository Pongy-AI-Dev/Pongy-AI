import test from 'node:test';
import assert from 'node:assert/strict';
import {createMailer,mailFailure,mailSettings} from '../lib/mail.js';

const config={
 mailProvider:'gmail',
 mailFrom:'Pongy AI <pongy.support@gmail.com>',
 gmailUser:'pongy.support@gmail.com',
 gmailClientId:'client-id',
 gmailClientSecret:'client-secret',
 gmailRefreshToken:'refresh-token'
};

test('Gmail API transport refreshes OAuth token and sends through HTTPS',async()=>{
 const calls=[];
 const fetchImpl=async(url,options)=>{
  calls.push({url,options});
  if(url==='https://oauth2.googleapis.com/token')return {ok:true,status:200,json:async()=>({access_token:'fixture-access-token-not-valid',expires_in:3600})};
  if(url==='https://gmail.googleapis.com/gmail/v1/users/me/messages/send')return {ok:true,status:200,json:async()=>({id:'message-id'})};
  throw new Error('Unexpected URL');
 };
 const mailer=createMailer({config,fetchImpl});
 assert.equal(mailer.provider,'gmail');
 assert.equal(mailer.configured,true);
 await mailer.send({to:'user@example.com',subject:'Pongy sign-in code',text:'Your code: 123456',id:'auth-test'});
 assert.equal(calls.length,2);
 assert.equal(calls[0].options.method,'POST');
 assert.equal(calls[1].options.headers.Authorization,'Bearer fixture-access-token-not-valid');
 const payload=JSON.parse(calls[1].options.body);
 const raw=Buffer.from(payload.raw,'base64url').toString('utf8');
 assert.match(raw,/From: Pongy AI <pongy.support@gmail.com>/);
 assert.match(raw,/To: user@example.com/);
 assert.ok(raw.includes('\r\n\r\nYour code: 123456'));
 assert.match(raw,/Your code: 123456/);
});

test('Gmail mode requires all OAuth credentials and a valid sender',()=>{
 assert.equal(mailSettings(config).configured,true);
 assert.equal(mailSettings({...config,gmailRefreshToken:''}).configured,false);
 assert.equal(mailSettings({...config,mailFrom:'invalid'}).configured,false);
});

test('Gmail API authentication errors are classified without exposing provider details',()=>{
 const result=mailFailure(Object.assign(new Error('private response'),{mailStatus:401,mailName:'invalid_grant'}));
 assert.equal(result.code,'MAIL_AUTH_FAILED');
 assert.doesNotMatch(result.error,/invalid_grant|private response/);
});
