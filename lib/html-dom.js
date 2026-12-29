import {parse,parseFragment,serialize} from 'parse5';

export const parseHtml=(html,{fragment=false}={})=>fragment?parseFragment(String(html??'')):parse(String(html??''));
export const renderHtml=node=>serialize(node);
export const isElement=node=>!!node&&typeof node.tagName==='string'&&Array.isArray(node.childNodes);
export function elements(root){
 const out=[];
 const visit=node=>{for(const child of node?.childNodes||[]){if(isElement(child))out.push(child);visit(child);}};
 visit(root);return out;
}
export function textContent(node){
 if(!node)return '';
 if(node.nodeName==='#text')return node.value||'';
 if(node.nodeName==='#comment')return '';
 return (node.childNodes||[]).map(textContent).join('');
}
export function htmlText(html){return textContent(parseHtml(html,{fragment:true}));}
function matches(node,selector){
 if(!isElement(node))return false;
 if(selector==='*')return true;
 const tag=selector.match(/^[a-z][a-z0-9:-]*/i)?.[0]?.toLowerCase()||'';
 if(tag&&node.tagName!==tag)return false;
 const classes=[...selector.matchAll(/\.([a-z0-9_-]+)/gi)].map(m=>m[1]);
 const classList=String(node.attrs?.find(a=>a.name==='class')?.value||'').split(/\s+/);
 if(classes.some(c=>!classList.includes(c)))return false;
 const attrs=[...selector.matchAll(/\[([a-z0-9_:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\]]+)))?\]/gi)];
 for(const m of attrs){const a=node.attrs?.find(x=>x.name===m[1].toLowerCase());if(!a)return false;const expected=m[2]??m[3]??m[4];if(expected!==undefined&&a.value!==expected.trim())return false;}
 return !!(tag||classes.length||attrs.length||selector==='*');
}
export function queryAll(root,selectorList){
 const selectors=String(selectorList||'').split(',').map(s=>s.trim()).filter(Boolean),out=[];
 for(const node of elements(root))if(selectors.some(s=>matches(node,s)))out.push(node);
 return out;
}
export const queryFirst=(root,selectors)=>queryAll(root,selectors)[0]||null;
export function closest(node,selector){
 for(let current=node;current;current=current.parentNode)if(matches(current,selector))return current;
 return null;
}
export function getAttr(node,name){return node?.attrs?.find(a=>a.name===name)?.value??null;}
export function setAttrs(node,attrs){node.attrs=Object.entries(attrs).map(([name,value])=>({name,value:String(value)}));}
export function removeNode(node){
 const parent=node?.parentNode;if(!parent?.childNodes)return;
 const i=parent.childNodes.indexOf(node);if(i>=0)parent.childNodes.splice(i,1);
 node.parentNode=null;
}
export function unwrapNode(node){
 const parent=node?.parentNode;if(!parent?.childNodes)return;
 const i=parent.childNodes.indexOf(node);if(i<0)return;
 const children=node.childNodes||[];
 parent.childNodes.splice(i,1,...children);
 for(const child of children)child.parentNode=parent;
 node.childNodes=[];node.parentNode=null;
}
export function appendText(node,value){
 if(!node.childNodes)node.childNodes=[];
 node.childNodes.push({nodeName:'#text',value:String(value),parentNode:node});
}
