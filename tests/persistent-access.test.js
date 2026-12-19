import test from 'node:test';
import assert from 'node:assert/strict';
import { constantTimeSecretMatch, persistentAccountAllowed } from '../lib/persistent-access.js';

const token='very-long-workflow-secret-for-integration-tests-0001';
const user={id:7,firebase_uid:'firebase_uid_123456789',email:'developer@example.test',email_verified:1};

test('matches internal workflow secrets exactly and rejects empty, short or changed values',()=>{
 assert.equal(constantTimeSecretMatch(token,token),true);
 assert.equal(constantTimeSecretMatch(token,token+'x'),false);
 assert.equal(constantTimeSecretMatch(token,''),false);
 assert.equal(constantTimeSecretMatch('',token),false);
 assert.equal(constantTimeSecretMatch(undefined,token),false);
});

test('requires a verified Firebase UID, fresh Firebase token and server-side developer authorization',()=>{
 assert.equal(persistentAccountAllowed({user,firebaseIdToken:'firebase-id-token-123456789012345',firebaseEmailVerified:true,developer:true}),true);
 assert.equal(persistentAccountAllowed({user:{...user,firebase_uid:undefined},firebaseIdToken:'firebase-id-token-123456789012345',firebaseEmailVerified:true,developer:true}),false);
 assert.equal(persistentAccountAllowed({user,firebaseIdToken:'short',firebaseEmailVerified:true,developer:true}),false);
 assert.equal(persistentAccountAllowed({user,firebaseIdToken:'firebase-id-token-123456789012345',firebaseEmailVerified:false,developer:true}),false);
 assert.equal(persistentAccountAllowed({user:{...user,email_verified:0},firebaseIdToken:'firebase-id-token-123456789012345',firebaseEmailVerified:true,developer:true}),false);
 assert.equal(persistentAccountAllowed({user,firebaseIdToken:'firebase-id-token-123456789012345',firebaseEmailVerified:true,developer:false}),false);
});
