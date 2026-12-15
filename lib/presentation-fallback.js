const clean=value=>String(value||'').replace(/[\\/:*?"<>|\x00-\x1f]/g,' ').replace(/\s+/g,' ').trim().slice(0,90);
export function presentationFallbackDetails(prompt,locale='en'){
 const value=String(prompt||'').trim();
 const presentationWord=/(?:презентац\p{L}*|слайд\p{L}*|power\s*point|\bpptx\b|\bpresentation\b|\bslides?\b|\bdeck\b)/iu.test(value),action=/(?:^|[^\p{L}])(?:сделай|создай|подготовь|составь|сгенерируй|сформируй|собери|нужна|нужны|мне нужна|пришли|дай|create|make|prepare|build|generate|draft|produce|need|want|give me|send me)(?=$|[^\p{L}])/iu.test(value),nounStart=/^(?:презентац\p{L}*|слайд\p{L}*|pptx|power\s*point|presentation|slides?)(?=$|[^\p{L}])/iu.test(value);
 if(value.length>16000||!presentationWord||(!action&&!nounStart))return null;
 const match=value.match(/(?<![\p{L}])(?:на тему|по теме|про|об|о|about|on|regarding)(?![\p{L}])\s+(.+)$/iu);
 const subject=clean(match?.[1]||value.replace(/^(?:пожалуйста[, ]*)?(?:сделай|создай|подготовь|составь|нужна|мне нужна|сгенерируй|make|create|prepare|build)\s+/iu,'').replace(/(?:презентац\p{L}*|power\s*point|\bpptx\b|\bpresentation\b|\bslides?\b|\bdeck\b)/giu,' '));
 if(!subject)return null;
 const ru=String(locale).toLowerCase().startsWith('ru'),title=(ru?'Шаблон презентации: ':'Presentation template: ')+subject;
 const items=ru?[
  ['Цель и аудитория','Опишите цель презентации, целевую аудиторию и ожидаемый результат. Заполните этот слайд своими проверенными сведениями.'],
  ['Контекст и определения','Дайте краткий контекст темы и определите основные понятия. Добавьте ссылки на надёжные первоисточники.'],
  ['Ключевые положения','Сформулируйте 2–3 тезиса по теме. Каждый тезис должен быть подтверждён проверяемым фактом или источником.'],
  ['Данные и доказательства','Добавьте актуальные числа, даты, графики и подписи. Укажите источник и дату публикации для каждого набора данных.'],
  ['Примеры и анализ','Добавьте реальные примеры и объясните, как они связаны с темой. Не используйте неподтверждённые или вымышленные случаи.'],
  ['Выводы и источники','Сведите выводы только из проверенных материалов. Перечислите источники, авторов и даты обращения.']
 ]:[
  ['Goal and audience','Describe the purpose, intended audience and expected outcome. Fill this slide with verified information.'],
  ['Context and definitions','Give a brief context for the topic and define key terms. Add links to reliable primary sources.'],
  ['Key points','State two or three topic-specific points. Support each point with a verifiable fact or source.'],
  ['Evidence and data','Add current figures, dates, charts and captions. Cite the source and publication date for every dataset.'],
  ['Examples and analysis','Add real examples and explain their relevance. Do not use invented or unverified cases.'],
  ['Conclusions and sources','Draw conclusions only from verified material. List sources, authors and access dates.']
 ];
 const prefix=ru?'Резервный шаблон. Автоматически проверить факты не удалось, поэтому содержимое не выдумано. ':'Fallback template. Facts could not be verified automatically, so no topic claims have been invented. ';
 return {title,subject,sections:items.map(([heading,text])=>({title:heading,text:prefix+text})),locale:ru?'ru':'en'};
}
