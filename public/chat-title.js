(function(root){
'use strict';
function chatTitle(value){
 var s=String(value||'').replace(/\s+/g,' ').trim();
 s=s.replace(/^(?:пожалуйста|please)[,!: ]+/i,'').trim();
 s=s.replace(/^(?:можешь|можете|could you|can you)[,!: ]+/i,'').trim();
 var chars=Array.from(s);
 if(chars.length<=30)return s;
 var head=chars.slice(0,29).join(''),cut=head.lastIndexOf(' ');
 if(cut>=12)head=head.slice(0,cut);
 return head.trimEnd()+'…';
}
root.PongyChatTitle=chatTitle;
})(globalThis);
