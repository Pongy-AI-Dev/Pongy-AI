(function(){
'use strict';
const status=document.getElementById('reviewsStatus');
const button=document.getElementById('loadReviewsBtn');
const mount=document.getElementById('trustindexWidget');
const ru=(navigator.language||'').toLowerCase().startsWith('ru');
document.querySelectorAll('[data-en][data-ru]').forEach(node=>{node.textContent=ru?node.dataset.ru:node.dataset.en;});
document.documentElement.lang=ru?'ru':'en';
const say=(en,ru)=>{status.textContent=ru?ru:en;};
function unavailable(){
 status.dataset.state='empty';
 say('The Trustindex widget has not been connected yet. Reviews will appear here after the site owner configures it.','Виджет Trustindex пока не подключён. Отзывы появятся здесь после настройки владельцем сайта.');
 button.hidden=true;
}
fetch('/reviews-config.json',{credentials:'same-origin',cache:'no-store'})
 .then(response=>{if(!response.ok)throw Error('Configuration unavailable');return response.json();})
 .then(config=>{
  if(!config||config.enabled!==true||typeof config.widgetId!=='string'||!/^[A-Za-z0-9_-]{16,64}$/.test(config.widgetId)){unavailable();return;}
  button.hidden=false;
  say('The review widget is ready. Load it when you want to view the reviews.','Виджет отзывов готов. Нажмите кнопку, когда захотите посмотреть отзывы.');
  button.addEventListener('click',()=>{
   if(button.disabled)return;
   button.disabled=true;
   button.textContent=ru?'Загружаем…':'Loading…';
   mount.setAttribute('aria-busy','true');
   say('Connecting to Trustindex…','Подключаемся к Trustindex…');
   const script=document.createElement('script');
   script.async=true;
   script.defer=true;
   script.referrerPolicy='no-referrer';
   script.src='https://cdn.trustindex.io/loader.js?'+encodeURIComponent(config.widgetId);
   script.onload=()=>{
    mount.setAttribute('aria-busy','false');
    status.dataset.state='loaded';
    say('The Trustindex loader has loaded. Reviews may take a moment to appear.','Загрузчик Trustindex подключён. Отзывы могут появиться через несколько секунд.');
    button.hidden=true;
   };
   script.onerror=()=>{
    mount.setAttribute('aria-busy','false');
    status.dataset.state='error';
    say('The review widget could not be loaded. Check the widget ID and try again.','Не удалось загрузить виджет. Проверьте ID виджета и попробуйте ещё раз.');
    button.disabled=false;
    button.textContent=ru?'Повторить загрузку':'Try again';
   };
   mount.appendChild(script);
  },{once:false});
 })
 .catch(()=>unavailable());
})();
