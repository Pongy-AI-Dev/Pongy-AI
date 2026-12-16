(function(root){
'use strict';
function requiresPaid(agent,thinking){return agent==='extra'||thinking==='extra';}
function normalize(agent,thinking,paid,developer){
 var nextAgent=['low','standard','flash','extra','plasmon'].includes(agent)?agent:'standard';
 var nextThinking=['low','middle','high','extra'].includes(thinking)?thinking:'middle';
 if(!developer&&nextAgent==='plasmon')nextAgent='standard';if(!paid){if(nextAgent==='extra')nextAgent='standard';if(nextThinking==='extra')nextThinking='high';}
 return Object.freeze({agent:nextAgent,thinking:nextThinking,changed:nextAgent!==agent||nextThinking!==thinking});
}
root.PongyAIChoicePolicy=Object.freeze({requiresPaid:requiresPaid,normalize:normalize});
})(window);
