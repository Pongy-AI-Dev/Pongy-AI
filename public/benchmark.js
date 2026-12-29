(function(){
"use strict";
const $=s=>document.querySelector(s);
const selected=new Set(["pongy","chatgpt","gemini"]);
const reasoningChoices=new Map();
let selectedMode="product";
let data=null;
const visibleModels=()=>((data?.models)||[]).filter(m=>(m.comparisonMode||"product")===selectedMode);
const fmtMs=v=>Number.isFinite(v)?(v>=1000?(v/1000).toFixed(2)+" с":Math.round(v)+" мс"):"—";
function safeExternalHref(value){try{const url=new URL(String(value||""),location.origin);return url.protocol==="https:"?url.href:"#";}catch{return "#";}}
function formatReliability(r){if(!r)return "";const bits=[];if(r.timeouts)bits.push("тайм-ауты "+r.timeouts);if(r.rateLimits)bits.push("429 "+r.rateLimits);if(r.httpErrors)bits.push("HTTP-ошибки "+r.httpErrors);if(r.emptyResponses)bits.push("пустые ответы "+r.emptyResponses);if(r.otherErrors)bits.push("прочие "+r.otherErrors);if(r.unsupportedTasks)bits.push("не поддерживаются "+r.unsupportedTasks);return bits.length?"Ошибки: "+bits.join(" · "):"Ошибок нет";}
function formatSettings(settings){if(!settings)return "";const bits=[];if(settings.family)bits.push("семейство "+settings.family);if(settings.variant)bits.push(settings.variant);if(settings.reasoningMode)bits.push(settings.reasoningMode);if(settings.reasoningEffort)bits.push("размышление "+settings.reasoningEffort);if(settings.reasoningParameter)bits.push(settings.reasoningParameter);if(settings.protocol)bits.push(settings.protocol);if(settings.execution)bits.push(settings.execution);if(Number.isInteger(settings.maxTokens))bits.push(settings.maxTokens+" токенов");if(settings.temperature===null||settings.temperature===false)bits.push("без temperature");else if(Number.isFinite(settings.temperature))bits.push("temp "+settings.temperature);if(Number.isFinite(settings.timeoutMs))bits.push("тайм-аут "+Math.round(settings.timeoutMs/1000)+" с");if(Number.isFinite(settings.delayMs))bits.push("пауза "+(settings.delayMs/1000).toFixed(1)+" с");if(settings.region)bits.push(settings.region);if(typeof settings.supportsImages==="boolean")bits.push(settings.supportsImages?"image input":"без image input");return bits.length?"Параметры прогона: "+bits.join(" · "):"";}
function renderModels(){
 const root=$("#modelList");root.innerHTML="";
 const counter=$("#selectedCount");if(counter)counter.textContent=String(selected.size);
 document.querySelectorAll(".catalog-add-button").forEach(button=>{const modelId=button.dataset.modelId;const active=selected.has(modelId);button.textContent=active?"Убрать из сравнения −":"Добавить +";button.setAttribute("aria-pressed",active?"true":"false");});
 const models=visibleModels();
 if(!models.length){root.innerHTML=selectedMode==="model"?'<p class="loading-line">Точные версии базовых моделей появятся после реальных прогонов и публикации проверенных данных.</p>':'<p class="loading-line">Нет участников в этом режиме.</p>';}
 models.forEach((m,i)=>{
  const b=document.createElement("button");b.type="button";b.className="model-option";b.setAttribute("aria-pressed",selected.has(m.id)?"true":"false");
  b.innerHTML='<span class="model-mark"></span><span class="model-copy"><strong></strong><small></small><em class="model-detail"></em></span><span class="model-check">✓</span>';
  b.querySelector(".model-mark").textContent=String(m.name||"?").slice(0,1);b.querySelector("strong").textContent=m.name;b.querySelector("small").textContent=m.org+" · "+m.kind;const settingsText=formatSettings(m.settings),reliabilityText=formatReliability(m.metrics?.reliability);b.querySelector(".model-detail").textContent=[m.modelVersion?"ID: "+m.modelVersion:"",m.detail,settingsText,reliabilityText].filter(Boolean).join(" · ");b.title=[m.detail,settingsText,reliabilityText,m.settings?.endpoint].filter(Boolean).join(" | ")||m.name;
  b.addEventListener("click",()=>{
   if(selected.has(m.id))selected.delete(m.id);
   else selected.add(m.id);
   renderModels();renderComparison();renderCategoryComparison();renderDimensionComparison();
  });
  root.appendChild(b);
 });
 $("#selectedCount").textContent=String(selected.size);
}
function renderComparison(){
 const chosen=visibleModels().filter(m=>selected.has(m.id)).sort((a,b)=>(Number.isFinite(b.score)?b.score:-1)-(Number.isFinite(a.score)?a.score:-1));
 const chart=$("#scoreChart"),empty=chart.querySelector(".chart-empty");
 const values=chosen.map(m=>({model:m,score:m.score??null})).filter(x=>Number.isFinite(x.score));
 if(values.length){
  empty.hidden=true;let bars=chart.querySelector(".chart-bars");if(!bars){bars=document.createElement("div");bars.className="chart-bars";chart.querySelector(".chart-grid").appendChild(bars)}
  bars.innerHTML="";
  values.forEach(({model,score})=>{const g=document.createElement("div");g.className="chart-bar-group";g.innerHTML='<span class="chart-bar-value"></span><div class="chart-bar"></div><span class="chart-bar-label"></span>';g.querySelector(".chart-bar-value").textContent=score.toFixed(1);g.querySelector(".chart-bar").style.height=Math.max(2,score)+"%";g.querySelector(".chart-bar-label").textContent=model.name;bars.appendChild(g)});
 }else{
  empty.hidden=false;const old=chart.querySelector(".chart-bars");if(old)old.remove();
 }
 const rows=$("#comparisonRows");rows.innerHTML="";
 if(!chosen.length){const tr=document.createElement("tr");tr.innerHTML='<td colspan="11" class="table-empty">Выбери системы слева.</td>';rows.appendChild(tr);return}
 chosen.forEach(m=>{
  const tr=document.createElement("tr");
  const rank=Number.isFinite(m.score)?String(chosen.filter(x=>Number.isFinite(x.score)&&x.score>m.score).length+1):"—";
  const cells=[rank,m.name,m.modelVersion||"Не зафиксирована",m.plan||"Не зафиксирован",Number.isFinite(m.score)?m.score.toFixed(1)+"/100":"—",Number.isFinite(m.metrics?.successRate)?m.metrics.successRate.toFixed(1)+"%":"—",Number.isFinite(m.metrics?.reliability?.failed)?String(m.metrics.reliability.failed):"—",fmtMs(m.metrics?.medianLatencyMs),fmtMs(m.metrics?.p95LatencyMs),fmtMs(m.metrics?.medianTtftMs),fmtMs(m.metrics?.p95TtftMs)];
  cells.forEach((v,i)=>{const td=document.createElement("td");td.textContent=v;if(i===1)td.style.fontWeight="700";if(i===6)td.title=formatReliability(m.metrics?.reliability);tr.appendChild(td)});
  rows.appendChild(tr);
 });
}
function renderCategories(){
 const root=$("#categoryList"),bar=$("#weightBar");root.innerHTML="";bar.innerHTML="";
 const colors=["#8a7cff","#64b9e8","#6bd0ad","#d8a56e","#d58ab9","#8b9fe6","#68c2c2","#c29ce5","#95bb75","#db9c80"];
 data.categories.forEach((c,i)=>{
  const item=document.createElement("article");item.className="category-item";
  item.innerHTML='<div class="category-item-top"><strong></strong><small></small></div><div class="category-meta"><div class="category-track"><div class="category-fill"></div></div><span class="category-weight"></span></div>';
  item.querySelector("strong").textContent=c.name;item.querySelector("small").textContent=c.tasks+" заданий";
  const description=document.createElement("p");description.className="category-description";description.textContent=c.description||"";item.appendChild(description);
  item.querySelector(".category-fill").style.width=c.weight+"%";item.querySelector(".category-weight").textContent=c.weight+"%";item.querySelector(".category-fill").style.background=colors[i];
  root.appendChild(item);
  const seg=document.createElement("span");seg.style.width=c.weight+"%";seg.style.background=colors[i];bar.appendChild(seg);
 });
}

function renderCategoryComparison(){
 const root=$("#categoryComparison");if(!root)return;
 const chosen=visibleModels().filter(m=>selected.has(m.id));
 root.innerHTML="";
 let hasScores=false;
 (data.categories||[]).forEach(category=>{
  const values=chosen.map(model=>({model,score:model.categoryScores?.[category.id]})).filter(x=>Number.isFinite(x.score)).sort((a,b)=>b.score-a.score);
  if(values.length)hasScores=true;
  const item=document.createElement("article");item.className="category-compare-row";
  const head=document.createElement("div");head.className="category-compare-head";
  const name=document.createElement("strong");name.textContent=category.name;
  const weight=document.createElement("small");weight.textContent=category.weight+"% веса";
  head.append(name,weight);item.appendChild(head);
  values.forEach(({model,score})=>{
   const line=document.createElement("div");line.className="category-model-score";
   const label=document.createElement("span");label.textContent=model.name;
   const track=document.createElement("div");track.className="category-model-track";
   const fill=document.createElement("i");fill.style.width=Math.max(0,Math.min(100,score))+"%";track.appendChild(fill);
   const value=document.createElement("b");value.textContent=score.toFixed(1);
   const coverage=model.categoryCoverage?.[category.id];
   const sample=document.createElement("small");sample.className="category-model-sample";
   sample.textContent=coverage&&Number.isFinite(coverage.reviewedTasks)&&Number.isFinite(coverage.expectedTasks)?coverage.reviewedTasks+"/"+coverage.expectedTasks:"—";
   sample.title=coverage?((coverage.coveragePct??0).toFixed(1)+"% покрытия · "+(coverage.fullyRepeated?"3+ повтора на каждом задании":"неполное покрытие")):"Нет данных о покрытии";
   line.append(label,track,value,sample);item.appendChild(line);
  });
  if(!values.length){const empty=document.createElement("p");empty.className="category-compare-empty";empty.textContent="Пока нет проверенных баллов";item.appendChild(empty);}
  root.appendChild(item);
 });
 if(!hasScores){const note=document.createElement("p");note.className="comparison-empty";note.textContent="Категориальные результаты появятся после проверки ответов. Ширина полос в блоке выше показывает вес категории, а не балл модели.";root.prepend(note);}
}

function renderDimensionComparison(){
 const root=$("#dimensionComparison");if(!root)return;
 const chosen=visibleModels().filter(model=>selected.has(model.id));
 root.innerHTML="";
 let hasScores=false;
 (data.dimensions||[]).forEach(dimension=>{
  const card=document.createElement("article");card.className="dimension-compare-card";
  const head=document.createElement("div");head.className="category-compare-head";
  const name=document.createElement("strong");name.textContent=dimension.name;
  const weight=document.createElement("small");weight.textContent=dimension.weight+"% критерия";
  head.append(name,weight);card.appendChild(head);
  chosen.forEach(model=>{
   const stat=model.dimensionScores?.[dimension.id]||{};
   if(!Number.isFinite(stat.score))return;
   hasScores=true;
   const line=document.createElement("div");line.className="dimension-model-score";
   const label=document.createElement("span");label.textContent=model.name;
   const track=document.createElement("div");track.className="category-model-track";
   const fill=document.createElement("i");fill.style.width=Math.max(0,Math.min(100,stat.score))+"%";track.appendChild(fill);
   const value=document.createElement("b");value.textContent=stat.score.toFixed(1);
   const sample=document.createElement("small");sample.textContent=Number.isFinite(stat.reviewedAnswers)?stat.reviewedAnswers+" отв.":"—";
   line.append(label,track,value,sample);card.appendChild(line);
  });
  if(!card.querySelector(".dimension-model-score")){const empty=document.createElement("p");empty.className="category-compare-empty";empty.textContent="Пока нет проверенных баллов";card.appendChild(empty);}
  root.appendChild(card);
 });
 if(!hasScores){const note=document.createElement("p");note.className="comparison-empty";note.textContent="Баллы по пяти критериям появятся после независимой проверки ответов.";root.prepend(note);}
}
function renderDimensions(){
 const root=$("#dimensionList");root.innerHTML="";
 data.dimensions.forEach(d=>{
  const row=document.createElement("div");row.className="dimension-row";
  row.innerHTML='<strong></strong><small></small><div class="dimension-track"><i></i></div>';
  row.querySelector("strong").textContent=d.name;row.querySelector("small").textContent=d.weight+"%";
  row.querySelector("i").style.width=d.weight/30*100+"%";root.appendChild(row);
 });
}
document.querySelectorAll("[data-mode]").forEach(button=>button.addEventListener("click",()=>{
 selectedMode=button.dataset.mode;selected.clear();
 document.querySelectorAll("[data-mode]").forEach(item=>{const active=item.dataset.mode===selectedMode;item.classList.toggle("active",active);item.setAttribute("aria-pressed",active?"true":"false");});
 renderModels();renderComparison();renderCategoryComparison();renderDimensionComparison();
}));
function renderModelCatalog(catalog){
 const root=$("#modelCatalogList");if(!root)return;root.replaceChildren();
 const addCatalogModel=model=>{
  if(!data)return;
  let row=(data.models||[]).find(item=>item.id===model.id);
  if(!row){
   row={id:model.id,name:model.name,org:model.org,kind:"Базовая модель",status:"catalogue",detail:[model.family,model.variant,model.reasoning?.summary,model.lifecycle].filter(Boolean).join(" · "),comparisonMode:"model",modelVersion:model.modelVersion||"не опубликован",plan:model.apiAvailability==="active"?"API":"Историческая модель",score:null,quality:null,categoryScores:{LOG:null,MAT:null,COD:null,FACT:null,EDU:null,INST:null,DOC:null,IMG:null,LANG:null,ROB:null},metrics:null,attempts:0,settings:{family:model.family,variant:model.variant,reasoningMode:model.reasoning?.mode||"неизвестно",reasoningEffort:model.reasoning?.default||null,reasoningParameter:model.reasoning?.apiParameter||null,protocol:model.protocol||null,execution:model.executionStatus==="runnable"?"готовность адаптера подтверждена":"каталог; запуск не подтверждён",supportsImages:!!model.supportsImages}};
   data.models.push(row);
  }
  if(selectedMode!=="model")selected.clear();
  selectedMode="model";
  document.querySelectorAll("[data-mode]").forEach(button=>{const active=button.dataset.mode==="model";button.classList.toggle("active",active);button.setAttribute("aria-pressed",active?"true":"false");});
  selected.add(model.id);
  const picked=reasoningChoices.get(model.id)||model.reasoning?.default||"";
  if(picked){row.settings={...(row.settings||{}),reasoningEffort:picked,reasoningParameter:model.reasoning?.apiParameter||null};}
  renderModels();renderComparison();renderCategoryComparison();renderDimensionComparison();
 };
 (catalog.models||[]).forEach(model=>{
  const card=document.createElement("article");card.className="model-catalog-card";
  const head=document.createElement("div");head.className="model-catalog-head";
  const org=document.createElement("span");org.className="model-catalog-org";org.textContent=model.org||"Provider";
  const status=document.createElement("span");status.className="model-catalog-status";status.textContent=model.lifecycle==="active"?"Доступна по данным каталога":model.lifecycle==="retired"?"Историческая / снята":"Статус не подтверждён";
  head.append(org,status);
  const title=document.createElement("h3");title.textContent=model.name;
  const id=document.createElement("code");id.className="model-catalog-id";id.textContent=model.modelVersion||"API ID не подтверждён";
  const meta=document.createElement("div");meta.className="model-catalog-meta";
  [["Поколение",model.family],["Вариант",model.variant],["Размышление",model.reasoning?.summary||model.mode],["Доступ",model.apiAvailability]].forEach(([label,value])=>{const item=document.createElement("div");const key=document.createElement("small");key.textContent=label;const val=document.createElement("strong");val.textContent=value||"неизвестно";item.append(key,val);meta.appendChild(item);});
  const parameter=document.createElement("p");parameter.className="model-catalog-parameter";parameter.textContent=model.reasoning?.apiParameter||"API-параметр размышления не подтверждён";
  const controls=document.createElement("div");controls.className="model-reasoning-controls";
  const label=document.createElement("label");label.textContent="Уровень размышления";
  const select=document.createElement("select");select.setAttribute("aria-label","Уровень размышления: "+model.name);
  const levels=model.reasoning?.levels||[];
  if(!levels.length){const option=document.createElement("option");option.value="";option.textContent=model.reasoning?.mode==="none"?"Нет отдельного режима":"Нет подтверждённых уровней";select.append(option);select.disabled=true;}
  else{
   levels.forEach(level=>{const option=document.createElement("option");option.value=level;option.textContent=level;select.append(option);});
   select.value=reasoningChoices.get(model.id)||model.reasoning?.default||levels[0];
   select.addEventListener("change",()=>{reasoningChoices.set(model.id,select.value);const row=(data?.models||[]).find(item=>item.id===model.id);if(row){row.settings={...(row.settings||{}),reasoningEffort:select.value,reasoningParameter:model.reasoning?.apiParameter||null};renderModels();} });
  }
  controls.append(label,select);
  const note=document.createElement("p");note.className="model-catalog-note";note.textContent=model.note||"";
  const footer=document.createElement("div");footer.className="model-catalog-footer";
  const badge=document.createElement("span");badge.className="catalog-only-badge";badge.textContent=model.executionStatus==="runnable"?"Адаптер запуска проверен":"Без результата Pongy";
  const link=document.createElement("a");link.href=safeExternalHref(model.source||model.evidence?.[0]?.url);link.target="_blank";link.rel="noopener noreferrer";link.textContent="Источник данных ↗";
  const add=document.createElement("button");add.type="button";add.className="catalog-add-button";add.textContent=selected.has(model.id)?"Убрать из сравнения −":"Добавить +";add.dataset.modelId=model.id;add.setAttribute("aria-pressed",selected.has(model.id)?"true":"false");
  add.addEventListener("click",()=>{if(selected.has(model.id)){selected.delete(model.id);renderModels();renderComparison();renderCategoryComparison();renderDimensionComparison();add.textContent="Добавить +";add.setAttribute("aria-pressed","false");}else{addCatalogModel(model);add.textContent="Убрать из сравнения −";add.setAttribute("aria-pressed","true");}});
  footer.append(badge,link);card.append(head,title,id,meta,controls,parameter,note,footer,add);root.appendChild(card);
 });
 const retired=$("#retiredModelAliases");if(retired){retired.replaceChildren();(catalog.retiredAliases||[]).forEach(alias=>{const p=document.createElement("p");p.textContent=alias.alias+" — "+alias.note;const a=document.createElement("a");a.href=safeExternalHref(alias.source);a.target="_blank";a.rel="noopener noreferrer";a.textContent="Источник ↗";p.append(" ",a);retired.appendChild(p);});}
}
function renderExternalBenchmarks(snapshot){
 const root=$("#externalBenchmarkGrid");if(!root)return;
 root.replaceChildren();
 if(!snapshot||!Array.isArray(snapshot.benchmarks)||!snapshot.benchmarks.length){const empty=document.createElement("p");empty.className="loading-line";empty.textContent="Внешние результаты пока недоступны.";root.appendChild(empty);return;}
 const labels={"adapter-ready":"Можно запускать Pongy после настройки ключа","adapter-pending":"Нужен адаптер набора и автооценка","capability-check":"Сначала проверить image input","agent-harness-required":"Нужен отдельный агентный стенд","not-replayable":"Нельзя воспроизвести без голосования Arena","harness-pending":"Нужен sandbox для проверки кода"};
 snapshot.benchmarks.forEach(benchmark=>{
  const card=document.createElement("article");card.className="external-benchmark-card";
  const head=document.createElement("div");head.className="external-benchmark-head";
  const title=document.createElement("h3");title.textContent=benchmark.name;
  const area=document.createElement("span");area.className="external-benchmark-area";area.textContent=benchmark.area||"Внешний тест";
  head.append(title,area);
  const metric=document.createElement("div");metric.className="external-benchmark-metric";metric.textContent=(benchmark.metric||"Метрика")+ " · "+(benchmark.scale||benchmark.unit||"");
  const snapshot=document.createElement("div");snapshot.className="external-benchmark-date";
  const snapshotDate=typeof benchmark.snapshotDate==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(benchmark.snapshotDate)?new Date(benchmark.snapshotDate+"T00:00:00Z"):null;
  snapshot.textContent="Срез данных: "+(snapshotDate&&!Number.isNaN(snapshotDate.getTime())?snapshotDate.toLocaleDateString("ru-RU",{day:"2-digit",month:"long",year:"numeric",timeZone:"UTC"}):"дата не указана");
  const description=document.createElement("p");description.className="external-benchmark-note";description.textContent=benchmark.methodNote||"";
  const list=document.createElement("ol");list.className="external-benchmark-results";
  (benchmark.results||[]).slice(0,7).forEach(item=>{
   const row=document.createElement("li");
   const model=document.createElement("span");model.className="external-benchmark-model";model.textContent=item.model;
   const value=document.createElement("strong");value.className="external-benchmark-value";const unitSuffix=benchmark.unit==="%"?"%":benchmark.unit==="Elo"?" Elo":benchmark.unit?(" "+benchmark.unit):"";value.textContent=Number.isFinite(item.score)?(Number.isInteger(item.score)?String(item.score):item.score.toFixed(1))+unitSuffix:"—";
   const status=document.createElement("small");status.className="external-benchmark-status";status.textContent=[item.status,item.evaluated].filter(Boolean).join(" · ");
   row.append(model,value,status);list.appendChild(row);
  });
  const footer=document.createElement("div");footer.className="external-benchmark-footer";
  const pongy=document.createElement("p");pongy.textContent=benchmark.kind==="usage"?"Тип данных: использование сервиса, не оценка качества. "+(benchmark.pongyRunNote||""):"Pongy: "+(labels[benchmark.pongyRun]||"статус не определён")+". "+(benchmark.pongyRunNote||"");
  const source=document.createElement("a");source.href=safeExternalHref(benchmark.sourceUrl);source.target="_blank";source.rel="noopener noreferrer";source.textContent="Источник: "+(benchmark.sourceName||"открыть") +" ↗";
  footer.append(pongy,source);
  if(benchmark.attribution){const attribution=document.createElement("small");attribution.className="external-benchmark-license";attribution.textContent=benchmark.attribution;footer.appendChild(attribution);}
  card.append(head,metric,snapshot,description,list,footer);root.appendChild(card);
 });
}
async function init(){
 try{
  const [res,catalogRes,external]=await Promise.all([fetch("/benchmark/public-results.json",{cache:"no-store"}),fetch("/benchmark/model-catalog.json",{cache:"no-store"}),fetch("/benchmark/external/leaderboards.json",{cache:"no-store"}).then(response=>response.ok?response.json():null).catch(()=>null)]);
  if(!res.ok||!catalogRes.ok)throw new Error("HTTP "+(!res.ok?res.status:catalogRes.status));
  data=await res.json();const catalog=await catalogRes.json();renderModelCatalog(catalog);renderExternalBenchmarks(external);
  renderModels();renderComparison();renderCategories();renderCategoryComparison();renderDimensions();renderDimensionComparison();
  if(Number.isFinite(data.runs)&&data.runs>0){const note=$(".tiny-note");if(note){const date=data.asOf?new Date(data.asOf):null;note.textContent=data.runs+" записей прогона"+(date&&!Number.isNaN(date.getTime())?" · обновлено "+date.toLocaleDateString("ru-RU"):"");}const status=$(".status-pill");if(status)status.textContent="● Есть прогоны";}
  const verified=(data.models||[]).filter(model=>Number.isFinite(model.score)).length;
  $(".core-number").innerHTML=verified+'<small>/'+(data.models||[]).length+'</small>';
  $(".core-caption").textContent="VERIFIED SYSTEMS";
  $(".core-state").textContent=verified?"ПОЛНЫЕ РЕЗУЛЬТАТЫ":data.runs>0?"ЕСТЬ ЧАСТИЧНЫЕ ПРОГОНЫ":"ПОКА НЕТ ПОЛНЫХ ОЦЕНОК";
 }catch(e){
  $("#modelList").innerHTML='<p class="loading-line">Не удалось загрузить данные. Попробуй обновить страницу.</p>';
 }
}
$("#themeToggle").addEventListener("click",()=>{document.body.classList.toggle("light");$("#themeToggle").textContent=document.body.classList.contains("light")?"☾":"◐"});
init();
})();