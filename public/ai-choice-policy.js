(function(root){
'use strict';
var AGENTS=['low','standard','flash','reasoning','coding','vision','extra','plasmon'];
var MODES=['auto','low','medium','high','extra_high','ultra','max','persistent'];
var OLD={middle:'medium',extra:'max',balanced:'medium',fast:'low',deep:'high',maximum:'max',reasoning:'high',none:'auto'};
function normalizeMode(value){var next=typeof value==='string'?value.trim().toLowerCase():'';next=OLD[next]||next;return MODES.includes(next)?next:'auto';}
function normalizeSpeed(value){var next=Number(value);return [1,1.5,2,3].includes(next)?next:1;}
function requiresPaid(agent,thinking){return agent==='extra'||normalizeMode(thinking)==='max';}
function normalize(agent,thinking,paid,developer,speed,persistentAvailable){
 var nextAgent=AGENTS.includes(agent)?agent:'standard';
 var nextThinking=normalizeMode(thinking);
 var nextSpeed=normalizeSpeed(speed);
 if(!developer&&nextAgent==='plasmon')nextAgent='standard';
 if(nextAgent==='extra'&&!paid)nextAgent='standard';
 if(nextThinking==='max'&&(!paid||nextAgent!=='extra'))nextThinking='ultra';
 if(nextThinking==='persistent'&&(!developer||nextAgent!=='plasmon'||persistentAvailable!==true))nextThinking='auto';
 return Object.freeze({agent:nextAgent,thinking:nextThinking,speedMultiplier:nextSpeed,changed:nextAgent!==agent||nextThinking!==thinking||nextSpeed!==normalizeSpeed(speed)||(speed!==undefined&&nextSpeed!==Number(speed))});
}
root.PongyAIChoicePolicy=Object.freeze({
 requiresPaid:requiresPaid,
 normalize:normalize,
 normalizeMode:normalizeMode,
 normalizeSpeed:normalizeSpeed,
 modes:Object.freeze(MODES.slice())
});
})(window);
