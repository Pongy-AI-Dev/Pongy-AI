(function(root){'use strict';
const known=new Set(['af','ar','be','cs','da','de','el','en','es','fi','fr','ga','he','hi','hu','id','it','ja','kk','ko','ky','nl','no','pl','pt','ro','ru','sv','th','tg','tr','uk','uz','vi','zh']);
const stop={
 en:['the','and','is','are','you','this','that','with','for','from','not','have','will','what','how','when','where','your','can','does','please'],
 de:['der','die','das','und','ist','nicht','mit','für','ein','eine','ich','sie','wir','auf','auch','aber','wird','sind','haben'],
 fr:['le','la','les','des','du','et','est','pas','pour','avec','une','un','que','dans','sur','je','nous','vous','mais','sont','être'],
 es:['el','la','los','las','de','del','y','que','para','con','una','un','está','por','es','como','pero','son','tiene'],
 pt:['não','uma','umas','o','os','as','que','de','do','da','para','com','está','você','um','mas','são'],
 it:['il','lo','gli','la','le','di','che','non','per','una','con','sono','è','del','della','questo','questa','ciao','posso','domanda','aiutare','anche'],
 nl:['het','een','van','en','niet','voor','met','dat','zijn','de','is','maar','wordt'],
 pl:['jest','nie','się','że','dla','oraz','czy','przez','który','która','tak','jak','został'],
 tr:['ve','bir','bu','için','değil','ile','olarak','nasıl','gibi','çok','ama','şu'],
 sv:['och','det','att','som','för','inte','med','är','en','ett','den','kan'],
 da:['og','det','at','som','for','ikke','med','er','en','et','den','kan'],
 no:['og','det','at','som','for','ikke','med','er','en','et','den','kan'],
 fi:['ja','että','on','ei','se','kun','myös','ovat','kanssa','tämä','voi'],
 ro:['și','este','sunt','pentru','care','din','nu','un','o','cu','acest','sau'],
 cs:['a','je','se','že','pro','na','v','to','s','jako','který','která'],
 hu:['és','hogy','nem','van','egy','az','a','is','meg','mint','mert','vagy'],
 id:['dan','yang','untuk','dengan','ini','itu','tidak','dari','pada','akan','juga'],
 vi:['và','của','là','không','một','cho','trong','được','này','với','các','những']
};
const tags={af:'af-ZA',ar:'ar-SA',be:'be-BY',cs:'cs-CZ',da:'da-DK',de:'de-DE',el:'el-GR',en:'en-US',es:'es-ES',fi:'fi-FI',fr:'fr-FR',ga:'ga-IE',he:'he-IL',hi:'hi-IN',hu:'hu-HU',id:'id-ID',it:'it-IT',ja:'ja-JP',kk:'kk-KZ',ko:'ko-KR',ky:'ky-KG',nl:'nl-NL',no:'nb-NO',pl:'pl-PL',pt:'pt-BR',ro:'ro-RO',ru:'ru-RU',sv:'sv-SE',th:'th-TH',tg:'tg-TJ',tr:'tr-TR',uk:'uk-UA',uz:'uz-UZ',vi:'vi-VN',zh:'zh-CN'};
function code(value){const s=String(value||'en').replace('_','-').toLowerCase().split('-')[0];return known.has(s)?s:'en';}
function count(text,pattern){return (text.match(pattern)||[]).length;}
function detect(value,fallback){
 const text=String(value||'').replace(/https?:\/\/\S+/g,' '),letters=Math.max(1,count(text,/\p{L}/gu));
 const scripts=[['ja',/[\u3040-\u30ff]/g],['ko',/[\uac00-\ud7af]/g],['zh',/[\u3400-\u9fff]/g],['ar',/[\u0600-\u06ff]/g],['he',/[\u0590-\u05ff]/g],['hi',/[\u0900-\u097f]/g],['th',/[\u0e00-\u0e7f]/g],['el',/[\u0370-\u03ff]/g]];
 for(const [lang,re] of scripts)if(count(text,re)/letters>.12)return lang;
 const cyr=count(text,/[\u0400-\u04ff]/g);
 if(cyr/letters>.2){if(/[әғқңөұүһ]/iu.test(text))return 'kk';if(/[іїєґ]/iu.test(text))return 'uk';if(/ў/iu.test(text))return 'be';if(/[қғҳ]/iu.test(text)&&!/ы|э|ё/iu.test(text))return 'uz';return 'ru';}
 const words=(text.toLocaleLowerCase().match(/[\p{L}]+/gu)||[]);
 if(words.length>=3){let best='';let bestScore=0;for(const [lang,list] of Object.entries(stop)){let score=0;for(const word of words)if(list.includes(word))score++;if(score>bestScore){best=lang;bestScore=score;}}if(bestScore>=2)return best;}
 return code(fallback);
}
root.PongySpeechLocale={detect,code,tag:locale=>tags[code(locale)]||'en-US'};
})(window);