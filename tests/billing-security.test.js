import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import {createApp} from '../server.js';
import {loadConfig} from '../lib/config.js';

async function fixture({provider='yookassa'}={}) {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pongy-billing-security-'));
  let clock=Date.UTC(2026,11,12,10);
  let createdPayload=null;
  let providerPayment=null;
  const calls=[];
  const configValues={
    DATA_DIR:dir,
    NODE_ENV:'development',
    FRONTEND_URL:'http://localhost:3000',
    PONGY_DEVELOPER_EMAILS:'admin@example.test',
    JWT_SECRET:'billing-security-jwt-'.repeat(4),
    SESSION_SECRET:'billing-security-session-'.repeat(4),
    BILLING_ENABLED:'true',
    ...(provider==='yookassa'
      ? {YOOKASSA_SHOP_ID:'fixture-shop',YOOKASSA_SECRET_KEY:'fixture-yookassa-secret'}
      : {STRIPE_SECRET_KEY:'fixture-stripe-secret',USD_RUB_RATE:'100'}),
  };
  const fetchImpl=async(url,options={})=>{
    calls.push({url:String(url),options});
    if(String(url).includes('api.yookassa.ru/v3/payments')&&options.method==='POST'){
      createdPayload=JSON.parse(options.body);
      return Response.json({
        id:'pay_fixture_123',
        confirmation:{confirmation_url:'https://yookassa.ru/checkout/fixture'},
      });
    }
    if(String(url).includes('api.yookassa.ru/v3/payments/')){
      return Response.json(providerPayment);
    }
    if(String(url)==='https://api.stripe.com/v1/checkout/sessions'&&options.method==='POST'){
      createdPayload=Object.fromEntries(new URLSearchParams(options.body));
      return Response.json({id:'cs_test_fixture_123',url:'https://checkout.stripe.com/c/pay_fixture'});
    }
    if(String(url).includes('https://api.stripe.com/v1/checkout/sessions/')){
      return Response.json(providerPayment);
    }
    throw new Error('Unexpected payment provider request: '+String(url));
  };
  const config=loadConfig(configValues,dir);
  const runtime=createApp({config,fetchImpl,now:()=>clock});
  for(const email of ['buyer@example.test','other@example.test']){
    runtime.db.prepare('INSERT INTO users(email,password,email_verified) VALUES(?,?,1)')
      .run(email,bcrypt.hashSync('fixture-password',4));
  }
  const server=await new Promise(resolve=>{
    const instance=runtime.app.listen(0,'127.0.0.1',()=>resolve(instance));
  });
  const base='http://127.0.0.1:'+server.address().port;
  async function request(route,method='GET',body,cookie=''){
    const response=await fetch(base+route,{method,headers:{
      Origin:base,Cookie:cookie,'Content-Type':'application/json',
    },body:body===undefined?undefined:JSON.stringify(body)});
    return {status:response.status,body:await response.text()};
  }
  async function login(email){
    const response=await fetch(base+'/api/login',{method:'POST',headers:{
      Origin:base,'Content-Type':'application/json',
    },body:JSON.stringify({email,password:'fixture-password'})});
    assert.equal(response.status,200);
    return response.headers.get('set-cookie').split(';')[0];
  }
  return {
    runtime,request,login,calls,
    get createdPayload(){return createdPayload;},
    set providerPayment(value){providerPayment=value;},
    get clock(){return clock;},
    advance(ms){clock+=ms;},
    async close(){
      server.closeAllConnections();
      await new Promise(resolve=>server.close(resolve));
      runtime.close();
      fs.rmSync(dir,{recursive:true,force:true});
    },
  };
}

test('YooKassa checkout ignores client price, discount, quantity and fake payment fields',async()=>{
  const f=await fixture({provider:'yookassa'});
  try{
    const buyer=await f.login('buyer@example.test');
    const other=await f.login('other@example.test');
    const created=await f.request('/api/billing/orders','POST',{
      product:'smart_pc',locale:'ru',minor:1,amount:0,quantity:-1,discount:100,
      promoCode:'FREE',status:'paid',paid:true,metadata:{pongy_order:'forged'},
    },buyer);
    assert.equal(created.status,200,created.body);
    const order=JSON.parse(created.body);
    assert.equal(order.status,'pending');
    assert.equal(order.currency,'RUB');
    assert.equal(order.minor,5000);
    assert.equal(f.createdPayload.amount.value,'50.00');
    assert.equal(f.createdPayload.amount.currency,'RUB');
    assert.equal(f.createdPayload.capture,true);
    assert.equal(f.createdPayload.metadata.pongy_order,order.id);
    assert.equal(f.createdPayload.description.includes('Smart PC'),true);
    assert.equal(f.runtime.db.prepare('SELECT status FROM billing_orders WHERE id=?').get(order.id).status,'pending');
    assert.equal(f.runtime.db.prepare('SELECT smart_pc_until FROM users WHERE email=?').get('buyer@example.test').smart_pc_until,0);

    const otherCheck=await f.request('/api/billing/orders/'+order.id,'GET',undefined,other);
    assert.equal(otherCheck.status,404);
    assert.equal(f.calls.filter(call=>call.url.includes('/v3/payments/pay_fixture_123')).length,0);

    f.providerPayment={
      id:'pay_fixture_123',status:'succeeded',paid:true,
      amount:{value:'0.01',currency:'RUB'},metadata:{pongy_order:order.id},
    };
    let mismatch=await f.request('/api/billing/orders/'+order.id,'GET',undefined,buyer);
    assert.equal(mismatch.status,502);
    assert.equal(f.runtime.db.prepare('SELECT status FROM billing_orders WHERE id=?').get(order.id).status,'pending');
    assert.equal(f.runtime.db.prepare('SELECT smart_pc_until FROM users WHERE email=?').get('buyer@example.test').smart_pc_until,0);
    assert.equal(f.runtime.db.prepare('SELECT COUNT(*) n FROM product_events').get().n,0);

    f.providerPayment={
      id:'pay_fixture_123',status:'succeeded',paid:true,
      amount:{value:'50.00',currency:'RUB'},metadata:{pongy_order:order.id},
    };
    f.advance(3001);
    const paid=await f.request('/api/billing/orders/'+order.id,'GET',undefined,buyer);
    assert.equal(paid.status,200,paid.body);
    assert.equal(JSON.parse(paid.body).status,'paid');
    assert(JSON.parse(paid.body).products.smart_pc.active);
    assert.equal(f.runtime.db.prepare('SELECT status FROM billing_orders WHERE id=?').get(order.id).status,'paid');
    assert.equal(f.runtime.db.prepare("SELECT COUNT(*) n FROM product_events WHERE id=?").get('payment:'+order.id).n,1);
    f.advance(3001);
    const repeated=await f.request('/api/billing/orders/'+order.id,'GET',undefined,buyer);
    assert.equal(repeated.status,200);
    assert.equal(JSON.parse(repeated.body).status,'paid');
    assert.equal(f.runtime.db.prepare("SELECT COUNT(*) n FROM product_events WHERE id=?").get('payment:'+order.id).n,1);
  }finally{await f.close();}
});

test('Stripe checkout fixes quantity and amount server-side and verifies amount before granting',async()=>{
  const f=await fixture({provider:'stripe'});
  try{
    const buyer=await f.login('buyer@example.test');
    const other=await f.login('other@example.test');
    const created=await f.request('/api/billing/orders','POST',{
      product:'smart_pc',locale:'en',quantity:-1,unit_amount:1,amount_total:1,
      status:'paid',paid:true,promoCode:'100OFF',discount:100,
    },buyer);
    assert.equal(created.status,200,created.body);
    const order=JSON.parse(created.body);
    assert.equal(order.status,'pending');
    assert.equal(order.currency,'USD');
    assert.equal(order.minor,200);
    assert.equal(f.createdPayload['line_items[0][quantity]'],'1');
    assert.equal(f.createdPayload['line_items[0][price_data][unit_amount]'],'200');
    assert.equal(f.createdPayload['line_items[0][price_data][currency]'],'usd');
    assert.equal(f.createdPayload['client_reference_id'],order.id);
    assert.equal(f.createdPayload['metadata[pongy_order]'],order.id);
    assert.equal(f.runtime.db.prepare('SELECT smart_pc_until FROM users WHERE email=?').get('buyer@example.test').smart_pc_until,0);

    const otherCheck=await f.request('/api/billing/orders/'+order.id,'GET',undefined,other);
    assert.equal(otherCheck.status,404);
    assert.equal(f.calls.filter(call=>call.url.includes('/checkout/sessions/cs_test_fixture_123')).length,0);

    f.providerPayment={
      id:'cs_test_fixture_123',currency:'usd',amount_total:1,
      payment_status:'paid',status:'complete',
      metadata:{pongy_order:order.id},client_reference_id:order.id,
    };
    const mismatch=await f.request('/api/billing/orders/'+order.id,'GET',undefined,buyer);
    assert.equal(mismatch.status,502);
    assert.equal(f.runtime.db.prepare('SELECT smart_pc_until FROM users WHERE email=?').get('buyer@example.test').smart_pc_until,0);
    assert.equal(f.runtime.db.prepare('SELECT COUNT(*) n FROM product_events').get().n,0);

    f.providerPayment={
      id:'cs_test_fixture_123',currency:'usd',amount_total:200,
      payment_status:'paid',status:'complete',
      metadata:{pongy_order:order.id},client_reference_id:order.id,
    };
    f.advance(3001);
    const paid=await f.request('/api/billing/orders/'+order.id,'GET',undefined,buyer);
    assert.equal(paid.status,200,paid.body);
    assert.equal(JSON.parse(paid.body).status,'paid');
    assert(JSON.parse(paid.body).products.smart_pc.active);
    assert.equal(f.runtime.db.prepare('SELECT status FROM billing_orders WHERE id=?').get(order.id).status,'paid');
    assert.equal(f.runtime.db.prepare("SELECT COUNT(*) n FROM product_events WHERE id=?").get('payment:'+order.id).n,1);
  }finally{await f.close();}
});
