import crypto from 'node:crypto';

export function constantTimeSecretMatch(expected,supplied){
 if(typeof expected!=='string'||typeof supplied!=='string'||!expected.length)return false;
 const left=Buffer.from(expected,'utf8'),right=Buffer.from(supplied,'utf8');
 return left.length===right.length&&crypto.timingSafeEqual(left,right);
}

export function persistentAccountAllowed({user,firebaseIdToken,firebaseEmailVerified,developer}={}){
 return !!(
  user&&Number.isSafeInteger(user.id)&&
  typeof user.firebase_uid==='string'&&/^[A-Za-z0-9_-]{8,128}$/.test(user.firebase_uid)&&
  typeof user.email==='string'&&user.email_verified===1&&
  typeof firebaseIdToken==='string'&&firebaseIdToken.length>20&&
  firebaseEmailVerified===true&&developer===true
 );
}
