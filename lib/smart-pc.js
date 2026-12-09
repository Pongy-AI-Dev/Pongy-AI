// Deliberately bounded commands: no shell, arbitrary paths, arbitrary key injection or guessed recipients.
export const WAKE_ALIASES=Object.freeze(['pongy ai','pongy','pong','ponger','pongery','понги эй ай','понги аи','понги ии','понги','понджи эй ай','понджи аи','понджи ии','понджи','понг','понгер','понгери']);
const OPEN_TARGETS=[
 ['notepad',/^(?:блокнот|notepad)$/u],
 ['calculator',/^(?:калькулятор|кальк|calculator)$/u],
 ['explorer',/^(?:проводник|файловый менеджер|file explorer|explorer)$/u],
 ['max',/^(?:макс|максе|max)$/u],
 ['settings',/^(?:настройки|параметры|параметры windows|settings)$/u],
 ['paint',/^(?:paint|mspaint|рисование|рисовалка)$/u],
 ['task_manager',/^(?:диспетчер задач|диспетчер задач windows|task manager)$/u],
 ['browser',/^(?:браузер|интернет браузер|веб браузер|browser|chrome|google chrome|хром|гугл хром|edge|microsoft edge|эдж|firefox|фаерфокс)$/u]
];
const OPEN_VERBS=/^(?:открой|открывай|запусти|запускай|включи|open|launch|start)\s+(?:мне\s+)?(.+?)$/u;
export function smartCommand(input){
 if(typeof input!=='string'||input.length>2000)return null;
 let s=input.normalize('NFKC').trim().toLowerCase().replace(/[.!?]+$/u,'').replace(/\s+/gu,' ');
 for(const alias of [...WAKE_ALIASES].sort((a,b)=>b.length-a.length)){
  if(s===alias||s.startsWith(alias+' ')||s.startsWith(alias+',')){s=s.slice(alias.length).replace(/^[,\s]+/u,'');break;}
 }
 s=s.replace(/^(?:пожалуйста|плиз|эй|hey)[,\s]+/u,'').replace(/\s+(?:пожалуйста|плиз)$/u,'').trim();
 if(/[?"«»]/u.test(s)||/(?:^|\s)(?:не|как|почему|зачем|don't|how|why)(?:\s|$)|do not/u.test(s))return null;
 const open=OPEN_VERBS.exec(s);
 if(open){
  const target=open[1].replace(/^(?:мне\s+)?/u,'').trim();
  if(/^(?:ютуб|ютюб|youtube)$/u.test(target))return {kind:'open',value:'youtube'};
  for(const [value,pattern] of OPEN_TARGETS)if(pattern.test(target))return {kind:'open',value};
 }
 if(/(?:напиши|отправь|write|send).*(?:макс|max)/u.test(s))return {kind:'clarify',value:'max_contact_and_message'};
 if(/^(?:покажи рабочий стол|сверни все окна|сверни окна|show desktop|minimize all)$/u.test(s))return {kind:'window',value:'show_desktop'};
 if(/(?:следующ(?:ий|ую) трек|следующ(?:ая|ую) песн|next track|следующий трек)/u.test(s))return {kind:'media',value:'next'};
 if(/(?:предыдущ(?:ий|ую) трек|предыдущ(?:ая|ую) песн|previous track)/u.test(s))return {kind:'media',value:'previous'};
 if(/(?:пауза|продолжи воспроизведение|воспроизведи|play pause|play or pause|play\/pause)/u.test(s))return {kind:'media',value:'play_pause'};
 if(/(?:звук|громкост|volume|sound)/u.test(s)){
  if(/(?:меньше|тише|убавь|уменьш|понизь|lower|down|quieter)/u.test(s))return {kind:'volume',value:'down'};
  if(/(?:больше|громче|прибавь|увеличь|подними|raise|up|louder)/u.test(s))return {kind:'volume',value:'up'};
  if(/(?:выключи|отключи|без звука|заглуши|mute)/u.test(s))return {kind:'volume',value:'mute'};
 }
 if(/(?:яркост|brightness|экран ярче|экран светлее|экран темнее)/u.test(s)){
  if(/(?:меньше|убавь|уменьш|понизь|темнее|lower|down)/u.test(s))return {kind:'brightness',value:'down'};
  if(/(?:больше|прибавь|увеличь|подними|выше|светлее|ярче|raise|up)/u.test(s))return {kind:'brightness',value:'up'};
 }
 if(/^(?:открой|открывай|запусти|запускай|включи|удали|нажми|напиши|отправь|установи|закрой|перемести|open|launch|click|type|delete|send|install|close|move)\s/u.test(s))return {kind:'unsupported',value:'automation'};
 return null;
}
