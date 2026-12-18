'use strict';
const toggle=document.getElementById('enabled');
const status=document.getElementById('status');
const statusCard=document.getElementById('statusCard');
const badge=document.getElementById('stateBadge');
const version=document.getElementById('version');

const copy={
 ru:{on:'ВКЛ',off:'ВЫКЛ',loading:'Загружаем настройку…',enabled:'Расширение включено. Pongy может запросить возврат к своей вкладке.',disabled:'Расширение выключено.',read:'Не удалось загрузить настройку.',write:'Не удалось сохранить настройку. Попробуйте ещё раз.',heading:'Переключение на Pongy',description:'Возвращает браузер к вкладке Pongy после распознанного голосового зова.',control:'Разрешить фокус вкладки',hint:'Вы управляете этим разрешением',privacy:'Ограниченный доступ',privacyText:'Расширение не использует микрофон, не читает переписку и не просматривает другие вкладки.',site:'Работает только на pongy-ai.devs.surf',tab:'Может активировать только вкладку, отправившую запрос',rate:'Между переключениями действует короткая пауза',footer:'Вкладка Pongy и голосовая активация должны оставаться включёнными.',open:'Открыть Pongy AI ↗'},
 en:{on:'ON',off:'OFF',loading:'Loading setting…',enabled:'Extension is enabled. Pongy can request a return to its own tab.',disabled:'Extension is turned off.',read:'Could not load the setting.',write:'Could not save the setting. Please try again.',heading:'Return to Pongy',description:'Brings the browser back to the Pongy tab after a recognized voice wake.',control:'Allow tab focus',hint:'You control this permission',privacy:'Restricted access',privacyText:'The extension does not use your microphone, read chats or inspect other tabs.',site:'Works only on pongy-ai.devs.surf',tab:'Can activate only the tab that sent the request',rate:'A short cooldown applies between focus requests',footer:'Keep your Pongy tab open and voice activation enabled.',open:'Open Pongy AI ↗'},
 es:{on:'ACT',off:'DES',loading:'Cargando ajuste…',enabled:'La extensión está activada. Pongy puede solicitar volver a su pestaña.',disabled:'La extensión está desactivada.',read:'No se pudo cargar el ajuste.',write:'No se pudo guardar el ajuste.',heading:'Volver a Pongy',description:'Devuelve el navegador a la pestaña de Pongy tras reconocer la llamada de voz.',control:'Permitir el enfoque de pestaña',hint:'Tú controlas este permiso',privacy:'Acceso limitado',privacyText:'La extensión no usa el micrófono, no lee chats ni inspecciona otras pestañas.',site:'Solo funciona en pongy-ai.devs.surf',tab:'Solo puede activar la pestaña que envió la solicitud',rate:'Hay una breve pausa entre solicitudes',footer:'Mantén abierta la pestaña de Pongy y activa la función de voz.',open:'Abrir Pongy AI ↗'},
 de:{on:'AN',off:'AUS',loading:'Einstellung wird geladen…',enabled:'Die Erweiterung ist aktiviert. Pongy kann die Rückkehr zum eigenen Tab anfordern.',disabled:'Die Erweiterung ist ausgeschaltet.',read:'Einstellung konnte nicht geladen werden.',write:'Einstellung konnte nicht gespeichert werden.',heading:'Zu Pongy zurückkehren',description:'Wechselt nach erkanntem Sprachruf zurück zum Pongy-Tab.',control:'Tab-Fokus erlauben',hint:'Du kontrollierst diese Berechtigung',privacy:'Begrenzter Zugriff',privacyText:'Die Erweiterung verwendet kein Mikrofon, liest keine Chats und prüft keine anderen Tabs.',site:'Funktioniert nur auf pongy-ai.devs.surf',tab:'Kann nur den anfragenden Tab aktivieren',rate:'Zwischen Fokus-Anfragen gilt eine kurze Pause',footer:'Der Pongy-Tab und die Sprachaktivierung müssen geöffnet bleiben.',open:'Pongy AI öffnen ↗'},
 fr:{on:'ACT',off:'ARR',loading:'Chargement du réglage…',enabled:'Extension activée. Pongy peut demander le retour à son onglet.',disabled:'Extension désactivée.',read:'Impossible de charger le réglage.',write:'Impossible d’enregistrer le réglage.',heading:'Revenir à Pongy',description:'Ramène le navigateur à l’onglet Pongy après un appel vocal reconnu.',control:'Autoriser le focus de l’onglet',hint:'Vous contrôlez cette autorisation',privacy:'Accès limité',privacyText:'L’extension n’utilise pas le microphone, ne lit pas les conversations et n’inspecte pas les autres onglets.',site:'Fonctionne uniquement sur pongy-ai.devs.surf',tab:'Peut activer uniquement l’onglet à l’origine de la demande',rate:'Une courte pause s’applique entre les demandes',footer:'L’onglet Pongy et l’activation vocale doivent rester ouverts.',open:'Ouvrir Pongy AI ↗'},
 nl:{on:'AAN',off:'UIT',loading:'Instelling laden…',enabled:'Extensie is ingeschakeld. Pongy kan terugkeer naar zijn eigen tabblad aanvragen.',disabled:'Extensie is uitgeschakeld.',read:'Instelling kon niet worden geladen.',write:'Instelling kon niet worden opgeslagen.',heading:'Terug naar Pongy',description:'Brengt de browser na een herkende spraakoproep terug naar het Pongy-tabblad.',control:'Tabbladfocus toestaan',hint:'Je beheert deze toestemming',privacy:'Beperkte toegang',privacyText:'De extensie gebruikt geen microfoon, leest geen chats en bekijkt geen andere tabbladen.',site:'Werkt alleen op pongy-ai.devs.surf',tab:'Kan alleen het tabblad activeren dat de aanvraag stuurde',rate:'Tussen focusaanvragen geldt een korte pauze',footer:'Houd het Pongy-tabblad open en spraakactivatie ingeschakeld.',open:'Pongy AI openen ↗'}
};
const locale=(navigator.language||'en').split('-')[0].toLowerCase();
const text=copy[locale]||copy.en;
const ids={heading:'heading',description:'description',controlTitle:'control',controlHint:'hint',privacyTitle:'privacy',privacyText:'privacyText',permissionSite:'site',permissionTab:'tab',permissionRate:'rate',footerHint:'footer',openSite:'open'};
for(const [id,key] of Object.entries(ids))document.getElementById(id).textContent=text[key];
document.documentElement.lang=copy[locale]?locale:'en';
version.textContent='v'+chrome.runtime.getManifest().version;

function render(){
 const state=toggle.checked?'on':'off';
 const label=toggle.checked?text.on:text.off;
 badge.textContent=label;badge.dataset.state=state;
 statusCard.dataset.state=state;status.textContent=toggle.checked?text.enabled:text.disabled;
 toggle.setAttribute('aria-checked',String(toggle.checked));
}
toggle.disabled=true;
status.textContent=text.loading;
chrome.storage.local.get('enabled').then(value=>{
 toggle.checked=value.enabled===true;
 render();
}).catch(()=>{
 statusCard.dataset.state='error';badge.dataset.state='error';badge.textContent='!';
 status.textContent=text.read;
}).finally(()=>{toggle.disabled=false;});

toggle.addEventListener('change',async()=>{
 const previous=!toggle.checked;toggle.disabled=true;
 try{await chrome.storage.local.set({enabled:toggle.checked});render();}
 catch{toggle.checked=previous;statusCard.dataset.state='error';status.textContent=text.write;}
 finally{toggle.disabled=false;}
});
