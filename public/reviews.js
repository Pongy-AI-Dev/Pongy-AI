(function(){
'use strict';
const ru=(navigator.language||'').toLowerCase().startsWith('ru');
document.documentElement.lang=ru?'ru':'en';
document.querySelectorAll('[data-en][data-ru]').forEach(node=>{node.textContent=ru?node.dataset.ru:node.dataset.en;});
const link=document.getElementById('trustindexReviewLink');
if(link){
 link.href='https://www.trustindex.io/reviews/pongy-ai.devs.surf';
 link.target='_blank';
 link.rel='noopener noreferrer';
}
})();
