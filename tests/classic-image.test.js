import test from 'node:test';import assert from 'node:assert/strict';import sharp from 'sharp';import {generateImage} from '../lib/artifacts.js';
test('Classic generates a validated JPEG without keys, payment or unsafe fallback',async()=>{const {classicImage}=await import('../lib/classic-image.js?success');const image=await sharp({create:{width:48,height:48,channels:3,background:'#9270ff'}}).jpeg().toBuffer();let calls=0;const result=await classicImage('A beautiful forest',async(url,opts)=>{calls++;url=new URL(url);assert.equal(url.origin,'https://image.pollinations.ai');assert.equal(url.searchParams.get('safe'),'true');assert.equal(url.searchParams.has('key'),false);assert.equal(url.searchParams.has('nologo'),false);assert.equal(opts.redirect,'error');assert.equal(opts.headers.Authorization,undefined);return new Response(image,{headers:{'content-type':'image/jpeg'}});});assert.equal(calls,1);assert.equal(result.file.generated,true);assert.equal(result.file.mime,'image/jpeg');assert.equal((await sharp(Buffer.from(result.file.base64,'base64')).metadata()).format,'jpeg');});
test('Classic never treats a payment-required or HTML response as a generated image',async()=>{for(const status of [402,200]){const {classicImage}=await import('../lib/classic-image.js?status='+status);const r=await classicImage('a tree',async()=>new Response('Pay or wait',{status,headers:{'content-type':'text/html','retry-after':'60'}}));assert.equal(r.file,undefined);assert.equal(r.code,status===402?'IMAGE_RATE_LIMIT':'IMAGE_INVALID');}});
test('Disabled generation cannot make a free or paid call',async()=>{let calls=0;const r=await generateImage({imageProvider:'pollinations',imageGenerationEnabled:false},'a tree',async()=>{calls++;});assert.equal(calls,0);assert.equal(r.code,'IMAGE_DISABLED');});

test('Pollinations receives a validated translated prompt instead of raw Russian text',async()=>{const image=await sharp({create:{width:48,height:48,channels:3,background:'#9270ff'}}).jpeg().toBuffer(),config={imageProvider:'pollinations',imageGenerationEnabled:true,geminiEnabled:true,geminiComplianceApproved:true,geminiKey:'fixture-google',geminiAllowPaid:false,geminiFastModel:'gemini-3.5-flash-lite'};let imageCalls=0;const result=await generateImage(config,'Сгенерируй фотореалистичное фото белой панды зимой',async(url,options)=>{if(url.includes('generativelanguage.googleapis.com'))return Response.json({choices:[{message:{content:JSON.stringify({translation:'A photorealistic photograph of a white panda in winter'})}}]});imageCalls++;const target=decodeURIComponent(new URL(url).pathname.split('/prompt/')[1]);assert.match(target,/white panda/);assert.match(target,/winter/);assert.match(target,/Required subjects from the user request: panda/);assert.match(target,/Photorealistic photograph/);assert.equal(options.redirect,'error');return new Response(image,{headers:{'content-type':'image/jpeg'}});});assert.equal(imageCalls,1);assert.equal(result.file.generated,true);assert.equal(result.file.mime,'image/jpeg');});

test('Russian image prompts retain a usable English fallback when no translation provider is configured',async()=>{const {prepareImagePrompt}=await import('../lib/image-prompt.js');const prompt=await prepareImagePrompt({},'Сгенерируй фотореалистичное фото белой панды зимой');assert.match(prompt,/Create/);assert.match(prompt,/white/);assert.match(prompt,/panda/);assert.match(prompt,/winter/);assert.doesNotMatch(prompt,/[А-Яа-яЁё]/);assert.match(prompt,/Composition:/);assert.match(prompt,/Lighting and color:/);});


test('English and Russian requests are both expanded into detailed English image prompts',async()=>{
 const {prepareImagePrompt}=await import('../lib/image-prompt.js?engineering');
 const config={geminiEnabled:true,geminiComplianceApproved:true,geminiKey:'fixture-google',geminiAllowPaid:false,geminiModel:'gemini-3.8-flash',geminiFastModel:'gemini-3.5-flash-lite'};
 const cases=[
  ['Сгенерируй фотореалистичное фото белой панды зимой','A photorealistic photograph of a white panda in winter. Composition: centered three-quarter portrait, balanced framing and natural perspective. Lighting: soft winter daylight with gentle shadows. Detail: realistic fur texture and crisp facial features.'],
  ['Create an editorial photograph of a blue bicycle beside a brick wall at sunrise','An editorial photograph of a blue bicycle beside a brick wall at sunrise. Composition: balanced three-quarter view with clear subject separation. Lighting: warm sunrise light with natural shadows. Detail: crisp bicycle geometry and realistic metal and brick textures.']
 ];
 for(const [request,translation] of cases){
  let calls=0;
  const prompt=await prepareImagePrompt(config,request,async(url,options)=>{
   calls++;const body=JSON.parse(options.body);
   assert.equal(body.model,'gemini-3.8-flash');
   assert.equal(body.temperature,0.25);
   assert.match(body.messages[0].content,/senior image-prompt engineer/);
   assert.match(body.messages[0].content,/balanced composition/);
   return Response.json({choices:[{message:{content:JSON.stringify({translation})}}]});
  });
  assert.equal(calls,1,'English and non-English image prompts must both use the server prompt engineer');
  assert.match(prompt,/Composition:/);
  assert.match(prompt,/Lighting:/);
  assert.match(prompt,/Detail:/);
 }
 const russian=await prepareImagePrompt(config,cases[0][0],async()=>{throw new Error('cached translation expected');});
 assert.match(russian,/Required subjects from the user request: panda/);
});

 
test('image prompt engineering falls back to an allowed free Gemini model',async()=>{
 const {prepareImagePrompt}=await import('../lib/image-prompt.js?free-fallback');
 const config={geminiEnabled:true,geminiComplianceApproved:true,geminiKey:'fixture-google',geminiAllowPaid:false,geminiModel:'gemini-9-ultra',geminiFastModel:'gemini-3.5-flash-lite'};
 let calls=0;
 const prompt=await prepareImagePrompt(config,'Сгенерируй белую панду зимой',async(url,options)=>{
  calls++;
  const body=JSON.parse(options.body);
  assert.equal(body.model,'gemini-3.5-flash-lite');
  return Response.json({choices:[{message:{content:JSON.stringify({translation:'A white panda in winter.'})}}]});
 });
 assert.equal(calls,1);
 assert.match(prompt,/white panda/);
 assert.match(prompt,/winter/);
});
