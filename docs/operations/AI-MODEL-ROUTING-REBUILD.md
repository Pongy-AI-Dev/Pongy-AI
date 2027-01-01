# Pongy AI — пересборка маршрутизации моделей

Статус на 01.01.2027: PR #78 автоматически объединён GitHub в main squash-коммитом 49f36dc61fb61f86e429c61f1c950a54f5d6ffc8 (01.01.2027, 19:35:14 UTC); полный PR run 53186983564 прошёл все восемь jobs. Vercel Preview на PR head был success. Post-merge run 53188767726 на main завершился failure только в WebKit suite tests/brand-time-ui.cjs; unit, Chromium, Firefox, files/syntax, audit и isolation прошли. Причина — JS очищал closing через 180 мс, хотя CSS exit-анимация длится 300 мс. Исправление внесено в Draft PR #80, head b2e951d; свежий CI run 53194684970 ещё выполняется. Локально целевой WebKit тест прошёл три раза, Chromium один раз; полный WebKit UI runner — 81/82 suites, один timeout settings-tools-ui.cjs, который отдельно прошёл 55/55 assertions. PR #80 остаётся Draft до полного GitHub CI.

Локальный финальный запуск после последних изменений: npm test — 1 401 тест, 1 400 успешно, 0 ошибок, 1 пропущен. npm run check и npm run check:release прошли: проверено 813 файлов, синтаксис 453 JavaScript и 16 JSON; npm audit --omit=dev --audit-level=high — 0 уязвимостей; secret scan и git diff --check прошли. Cloudflare failover и SQLite restore тесты включены в общий backend прогон. Полный локальный Chromium UI suite после исправления offline-session race — 82/82 suites, 0 ошибок. Offline test теперь подтверждает /api/me HTTP 200 и скрытие auth screen после retry, а не только enabled composer.

Реальные provider E2E и проверка прав/расхода Neurons не выполнены: в изолированном рабочем окружении нет отдельных staging API-ключей, а production secrets нельзя копировать или использовать для тестов. Реальный Firestore-проект/emulator restore drill также не выполнен: локально нет Firebase CLI и отдельной тестовой service-account конфигурации. Mock drill не считается подтверждением доступа к реальному Firestore.

Порядок моделей в task-specific queues остаётся предварительным seed ranking, пока одна и та же контролируемая Pongy Benchmark suite не даст сопоставимые результаты с повторами и независимой слепой оценкой. Artificial Analysis — внешний справочный snapshot, не результат Pongy. Gemini остаётся выключенным; Cloudflare text inference — CLOUDFLARE_TEXT_ENABLED=false по умолчанию. Не включать платные маршруты. Не изменять production database или секреты ради проверок.

Исходная спецификация: feat/ai-model-routing-rebuild-20261221; отдельный PR #75 содержит предыдущие изменения памяти/failover. PR #75 не объединять автоматически и не закрывать в рамках PR #78.

## Проверки и остаточные ограничения

- Локальные unit/integration и UI проверки после последних исправлений проходят: npm test — 1 401 тест, 1 400 pass, 0 fail, 1 skipped; Chromium UI — 82/82 suites, 0 failures.
- npm run check и npm run check:release прошли (813 файлов, 453 JS, 16 JSON); npm audit — 0 production-зависимостей с уязвимостями; secret scan и git diff --check прошли.
- PR #78 merged commit 49f36dc61fb61f86e429c61f1c950a54f5d6ffc8. PR CI run 53186983564: восемь jobs success. Post-merge run 53188767726 на main выявил один WebKit failure в tests/brand-time-ui.cjs; root cause — 180-мс JS cleanup обрывал 300-мс CSS exit. Draft PR #80 (head b2e951d) исправляет таймер на 340 мс и усиливает regression test; targeted WebKit прошёл 3 последовательных повтора, Chromium — 1. Свежий PR run 53194684970 ещё выполняется. Полный локальный WebKit UI runner прошёл 81/82 suites; единственный timeout settings-tools-ui.cjs независимо прошёл 55/55 assertions.
- Cloudflare failover проверен через mocks; live endpoint/permission/budget проверка остаётся внешней из-за отсутствия отдельного staging token.
- SQLite snapshot/restore проходит как настоящий SQLite round-trip поверх mock Firestore REST. Firestore emulator/отдельный проект остаётся дополнительной внешней проверкой.
- Никакие seed ranking не выдавать за доказанный best-to-worst рейтинг до собственного benchmark.
- Gemini остаётся compliance-gated и disabled; paid OpenRouter/DeepSeek routes остаются disabled.
- Не изменять Render env, secrets, database или service settings. В runbook зафиксирован production auto-deploy на main; факт live deploy после merge не подтверждён. В Render MCP сейчас нет выбранного workspace, поэтому read-only проверка требует подтверждения пользователя: в списке доступен workspace My Workspace. Не выбирать workspace самостоятельно.


## Цель

Перестроить выбор модели в Pongy так, чтобы для каждой задачи использовалась своя цепочка от наиболее подходящей модели к следующим резервам. Не ломать текущие провайдеры, динамический каталог OpenRouter, интерфейс выбора моделей, стриминг, продолжение длинных ответов, лимиты, историю, инструменты и агентный workflow.

Не делать один общий список для всех запросов. Не выбирать модель по размеру/названию, заявленной мощности или одной метрике. Сначала определить фактическую задачу и обязательные возможности, затем отсортировать допустимые модели по подтверждённому качеству для этой задачи, затем учитывать доступность и скорость.

## Важные ограничения и текущая инфраструктура

- Production Render: `pongy-server`, Frankfurt, план Free, ветка `main`, auto-deploy включён.
- Staging Render: `pongy-security-staging`, Frankfurt, план Free, ветка `security/shared-rate-limit-store`, auto-deploy выключен.
- Production уже содержит имена переменных `OPENROUTER_KEY`, `GEMINI_API_KEY`, `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`. Значения секретов не извлекать, не логировать, не переносить в GitHub и не показывать пользователю.
- Staging не содержит ключей OpenRouter, Gemini или Cloudflare. Не копировать туда production secrets. Для staging владелец должен создать отдельные ограниченные ключи/токены.
- В Render сохранены `DEEPSEEK_ENABLED=false` и `DEEPSEEK_ALLOW_PAID=false`, без запуска deploy. Следующий деплой применит эти значения. Это отключает прямой платный DeepSeek API, но не бесплатную модель `deepseek/deepseek-v4.1-flash-1214:free` через OpenRouter.
- OpenRouter модель `deepseek/deepseek-v4.1-flash-1214:free` — основной бесплатный DeepSeek route. Не путать его с прямым `https://api.deepseek.com`, где используется платный API.
- Не включать платные OpenRouter модели. Для OpenRouter продолжать требовать `:free` ID и все нулевые ценовые поля; сохранять fail-closed проверку.
- Plasmon остаётся developer-only. Не добавлять его в общедоступные цепочки и не менять entitlement policy.
- Генерация изображений — отдельная подсистема. Не ломать текущие профили генерации изображений и не заменять image models текстовыми моделями.
- Не создавать/перезаписывать, не раскрывать и не тестировать секреты через GitHub. Все секреты должны оставаться в Render.

## Gemini 4 Hydrogen — обязательный compliance gate

Модель технически сильная, но нельзя включать её в публичную маршрутизацию до подтверждения соответствия правилам Google:

1. Google Gemini API Additional Terms требуют, чтобы API developer/operator был не младше 18 лет.
2. Google запрещает использовать Gemini API в приложениях, ориентированных на несовершеннолетних или с высокой вероятностью использования несовершеннолетними.
3. Для пользователей из ЕЭЗ, Швейцарии и Великобритании Google требует Paid Services; для Gemini API это Cloud Project с активным Cloud Billing.
4. Бесплатная квота и наличие API key сами по себе не доказывают выполнение этих условий.

До документально подтверждённого approval взрослым владельцем проекта и подтверждения допустимой взрослой аудитории:
- не активировать Gemini API в production и staging;
- не пытаться обходить возрастные/региональные ограничения;
- оставить Gemini provider feature-gated/disabled по безопасному серверному флагу;
- показывать в internal diagnostics понятную причину `provider_compliance_disabled`, без показа секретов;
- не считать Gemini Hydrogen бесплатным production fallback только из-за наличия free quota.
Если условия не выполнены, остальные цепочки должны полностью работать без Gemini.

После отдельного законного approval Hydrogen может быть добавлен в соответствующие позиции как опциональный route; его нельзя автоматически включать только потому, что ключ присутствует.

## Каталог моделей и точные ID

### OpenRouter (нулевая цена должна подтверждаться live catalog)

- DeepSeek V4.1 Flash 1214: `deepseek/deepseek-v4.1-flash-1214:free`
  - text + image input; tools; контекст около 1M; сильная работа с параллельными tool calls.
- NVIDIA Nemotron 3 Ultra: `nvidia/nemotron-3-ultra-550b-a55b:free`
  - text; reasoning; tools; контекст до 1M; долгие агентные задачи и сложный анализ.
- NVIDIA Nemotron 3.5 Super VL: `nvidia/nemotron-3.5-super-vl:free`
  - text, image, video; документы, GUI, видео; tools; контекст до 1M.
- Z.ai GLM-5.3: `z-ai/glm-5.3:free`
  - text-only; reasoning always-on; tools; контекст около 1M. Может быть медленной; не ставить в быстрые цепочки без измеренной необходимости.
- Recursive Flint 1.1: `recursive/flint-v1.1:free`
  - coding-agent специализация, codebase exploration, bug fixing, implementation, tests; tools; контекст 262K.
- Meta Muse Ember 1.1: `meta/muse-ember-1.1:free`
  - text, image, audio, video, files; tools; контекст около 1M; оптимизирована для high-volume agent execution и низкой задержки.
  - Есть ограничение OpenRouter: сейчас модель не поддерживается EU in-region routing. Если Pongy требует строгую EU in-region маршрутизацию, исключать её из EU route; не обходить это требование.
- Google Gemma 4 26B A4B: `google/gemma-4-26b-a4b-it:free`
  - text, image, video; tools; контекст 262K.
- Существующие модели оставлять в live catalog, если проходят условия нулевой цены и capability check. Не удалять существующие работающие резервы без benchmark evidence.

### Cloudflare Workers AI (отдельный провайдер, не OpenRouter)

- GLM-4.7 Flash: `@cf/zai-org/glm-4.7-flash`
  - 131K context, function calling, reasoning, multilingual (100+ languages), zero-data-retention по карточке модели.
- Gemma 4 26B A4B: `@cf/google/gemma-4-26b-a4b-it`
  - 256K context, function calling, reasoning, vision.
- Оба перечислены Cloudflare как доступные на Workers Free, но это НЕ безлимитные модели и НЕ zero-price OpenRouter модели.
- Workers AI имеет общий лимит 10,000 Neurons/day на весь аккаунт; сброс в 00:00 UTC. На Workers Free превышение приводит к отказу запросов; Workers Paid тарифицирует превышение по ставке Cloudflare. Из этого лимита также расходуются текущие Cloudflare image generation tasks.
- Обязательно реализовать общий бюджет/счётчик для всех Cloudflare моделей и image generation; не давать text route истощать бюджет изображений. Fail closed при недоступности счётчика/квоты.
- Не подключать Cloudflare GLM-5.3, Cloudflare DeepSeek V4.x и другие модели, которые требуют Paid plan, без отдельного подтверждения и явного биллингового разрешения.
- Production уже имеет Cloudflare token и account ID по именам переменных. Повторно использовать токен только если подтверждено, что он имеет `Workers AI Write` (или подходящую разрешённую Cloudflare permission). Не выводить его значение.
- Для staging нужен отдельный restricted token с минимальной Workers AI permission и account ID. Не копировать production token.
- Не включать Cloudflare text provider до реализации адаптера, дневного budget guard и проверки фактической доступности/прав токена.

## Предлагаемые цепочки (seed rankings, требуют валидации Pongy Benchmark)

Рейтинг ниже — стартовая политика по предназначению и опубликованным карточкам/бенчмаркам, а не утверждение, что все scores получены на одном идентичном harness. Не сравнивать напрямую несопоставимые Terminal-Bench, Terminal-Bench-AA, SWE-sweep и SWE-Bench Verified результаты.

### 1. Разработка ПО, архитектура, написание и рефакторинг кода
1. Gemini 4 Hydrogen — условно, только после compliance approval; Google SWE-sweep указан на уровне 13.5, но сравнение с другими отчётами не является идеальным apples-to-apples.
2. DeepSeek V4.1 Flash 1214 — основной доступный сейчас OpenRouter free кандидат; SWE-sweep 13.1 в собственном отчёте DeepSeek.
3. Nemotron 3 Ultra — сильный сложный reasoning/coding fallback; опубликован SWE-Bench Verified score 71.9, другая методика, не сравнивать непосредственно с SWE-sweep.
4. GLM-5.3 — длинные software engineering задачи; учитывать медленную генерацию.
5. Flint 1.1 — специализированные codebase fixes, bug fixes, code changes and tests.
6. Muse Ember 1.1 — короткие coding subtasks и массовые/повторяющиеся действия.
7. Cloudflare GLM-4.7 Flash — дополнительный быстрый tool-calling резерв при наличии Neurons budget.

### 2. Терминал, Computer Use и многошаговый tool execution
1. DeepSeek V4.1 Flash 1214 — Terminal-Bench 4.1 61.1 в заявленном отчёте; параллельный tool calling.
2. Gemini 4 Hydrogen — условно после compliance approval; Google указывает Terminal-Bench 4.1 57.0 (cheating-adjusted).
3. Muse Ember 1.1 — сильная high-volume agent execution и низкая задержка; её Terminal-Bench 4.1-AA результат не сопоставлять напрямую с обычным Terminal-Bench.
4. Nemotron 3 Ultra.
5. GLM-5.3.
6. Flint 1.1.
7. Cloudflare GLM-4.7 Flash.

### 3. Сложные рассуждения, математика, логика, планирование
1. DeepSeek V4.1 Flash 1214 — сильный опубликованный THU-ResearchMath result; датасет небольшой/закрытый, учитывать ограничение.
2. Gemini 4 Hydrogen — условно после compliance approval и с корректной поддержкой thinking level.
3. Nemotron 3 Ultra — long-context, reasoning, agentic workflows.
4. GLM-5.3 — резерв reasoning-heavy задач.
5. Gemma 4 26B A4B.
6. Muse Ember 1.1 — не считать заменой крупной reasoning модели для особо трудных задач.

### 4. Исследование и анализ информации
1. Gemini 4 Hydrogen — условно после compliance approval.
2. Nemotron 3 Ultra — long-context analysis, RAG, tool use.
3. DeepSeek V4.1 Flash 1214.
4. GLM-5.3.
5. Gemma 4 26B A4B.
6. Muse Ember 1.1 — массовая extraction/collection subtask, а не единственный финальный reviewer.

Отдельно: поиск выполняет search subsystem. Модель обязана открыть релевантные страницы, проверить соответствие критериям запроса, проверить дату публикации и дату самого события, сопоставить фактическое содержимое, подтвердить ключевые утверждения несколькими источниками. Не выдавать первую поисковую ссылку за завершённое исследование.

### 5. Общий чат, объяснения и ответы
1. Gemini 4 Hydrogen — только gated/compliance-approved.
2. DeepSeek V4.1 Flash 1214.
3. Nemotron 3 Ultra.
4. Muse Ember 1.1 для быстрых и простых диалогов, если поддерживается требуемая география.
5. GLM-5.3.
6. Gemma 4 26B A4B.
7. Cloudflare GLM-4.7 Flash как ограниченный резерв.

### 6. Изображения, скриншоты, интерфейсы и визуальный разбор
1. Nemotron 3.5 Super VL — основной специализированный OpenRouter vision/video route.
2. Gemini 4 Hydrogen — условно после compliance approval.
3. Gemma 4 26B A4B.
4. Muse Ember 1.1 — только если EU in-region policy это допускает.
5. DeepSeek V4.1 Flash 1214 — как image-capable reasoning fallback.
6. Cloudflare Gemma 4 26B A4B — отдельный дополнительный route с Neurons budget.

Не передавать image payload в text-only GLM-5.3 или Nemotron Ultra. Перед route selection обязательно проверять `vision=true` в live model metadata.

### 7. Видео
1. Nemotron 3.5 Super VL — специализированное video understanding.
2. Gemini 4 Hydrogen — только после compliance approval.
3. Gemma 4 26B A4B — проверять фактическую video support и лимиты входного формата.
4. Muse Ember 1.1 — если допускается региональной политикой и provider действительно принимает видео.
5. Для текстового последующего reasoning разрешить DeepSeek/Ultra только после безопасного frame/audio extraction и корректной упаковки кадров; не помечать текстовую модель как native-video capable.

Соблюдать действующие требования Pongy: пользовательский исходный видеофайл остаётся playable в интерфейсе; не заменять исходник набором кадров. Обработка кадров и chunks выполняется сервером/внутренним pipeline, не меняя оригинальный attachment.

### 8. Документы, PDF, файлы и таблицы
1. Gemini 4 Hydrogen — gated.
2. Nemotron 3.5 Super VL — page-image/document understanding.
3. Gemma 4 26B A4B — multimodal document analysis.
4. Muse Ember 1.1 — high-volume extraction, если разрешён регион.
5. DeepSeek V4.1 Flash 1214 — анализ извлечённого текста и сложные выводы.
6. Nemotron 3 Ultra — synthesis по большим текстовым материалам.

Табличные и математические операции по возможности выполнять детерминированными библиотеками/кодом и проверять результат, а не поручать модели угадывать расчёты.

### 9. Редактирование, письмо, перевод и стилистика
1. Gemini 4 Hydrogen — gated.
2. DeepSeek V4.1 Flash 1214.
3. Gemma 4 26B A4B.
4. Cloudflare GLM-4.7 Flash — multilingual, 100+ languages, tool calling.
5. Muse Ember 1.1 — быстрые массовые операции, если доступен регионально.
6. GLM-5.3 — только когда требуется глубокая reasoning/editing работа; он медленнее.

### 10. Презентации и длинные документы
1. Gemini 4 Hydrogen — gated.
2. DeepSeek V4.1 Flash 1214.
3. Nemotron 3 Ultra.
4. GLM-5.3.
5. Gemma 4 26B A4B.
6. Muse Ember 1.1.

Модель создаёт содержание и структуру; существующий генератор файлов формирует PPTX/DOCX/PDF. Обязательно открыть/проверить итоговый файл, слайды, разметку и текст.

### 11. Быстрые вспомогательные операции
1. Muse Ember 1.1 — только если региональный routing допускает модель.
2. Cloudflare GLM-4.7 Flash — только при свободном Cloudflare neuron budget.
3. Gemma 4 26B A4B.
4. DeepSeek V4.1 Flash 1214.

Скорость нельзя считать постоянной характеристикой. Runtime telemetry может улучшать выбор внутри одной качественной tier, но не должна переставлять слабую модель выше более качественной, если это ухудшает ответ.

## Реализация архитектуры

### A. Единый registry возможностей

Создать единый декларативный registry моделей с полями:
- stable ID, provider, canonical model ID;
- provider tier: free OpenRouter / Cloudflare shared-neuron / paid-disabled / compliance-gated;
- text/image/audio/video/document input capabilities;
- tool calling, parallel tool calling, JSON/structured output;
- reasoning support and supported effort levels;
- context/output limits;
- EU/in-region support restrictions;
- rate-limit/cooldown and provider availability;
- benchmark scores с названием теста, датой, harness, source URL и пометкой несопоставимости;
- daily budget group, если применимо.

Нельзя угадывать capability по имени модели. Live catalog metadata имеет приоритет; registry дополняет то, что API не отдаёт.

### B. Task classifier

Разбить текущие общие профили на отдельные task types:
`general`, `coding`, `terminal_agent`, `reasoning_math`, `research`, `vision`, `video`, `files_documents`, `editing_translation`, `presentation`, `fast_subtask`.

Классификатор учитывает текст, режим пользователя, реальные вложения/медиа, выбранные инструменты, требования к контексту и output format. При нескольких типах выбирать основной и обязательные capability tags. Не передавать изображение модели без vision, видео — модели без native video, tool workflow — модели без function calling.

### C. Task-specific ranked queues

Реализовать отдельные списки/tiers для каждой категории. Внутри tier:
- primary choice according to benchmark fit;
- fallback order according to task quality;
- speed tie-break only within comparable quality tier;
- per-model cooldown and provider cooldown;
- exclude unsupported modalities and insufficient context;
- exclude paid routes and compliance-gated routes unless explicitly approved.

Не сортировать каждую задачу по общему `capabilityHint` с эвристиками размера/слов в model id.

### D. Provider order and failover

Сейчас `directCandidates()` может поставить Gemini перед OpenRouter, а затем отдельный merge logic снова меняет итоговую очередь. Убрать конфликтующие места и формировать один окончательный candidate list в одном месте, с сохранением выбранной пользователем разрешённой модели.

- Платформенный failover при 401/403/404/402/429/5xx/network timeout/empty response/stream refusal/inactivity.
- При провайдерном account/global quota error не повторять тот же provider на каждой его модели.
- При model-specific overload перейти к следующей модели.
- При malformed/empty answer — следующий model candidate, а для важных задач — независимая проверка ответа.
- Сохранять стрим reset semantics, continuation, usage accounting, cancellation, client disconnect handling and bounded total/attempt deadlines.
- Не логировать user prompt, image/audio/video payload или secret в provider health logs.
- Не утверждать пользователю, что модель сменилась/задача выполнена, если это не подтверждено реальным результатом.

### E. Cloudflare Workers AI adapter

Создать отдельный server-side adapter для `@cf/...` моделей. Поддержать Cloudflare's documented REST endpoint, authentication, response normalization, streaming если поддерживается и function/tool calling compatibility.

Передавать строго allowlisted model IDs, никогда не принимать произвольный model ID/base URL от клиента. Использовать текущие server-side env:
- `CLOUDFLARE_ACCOUNT_ID`
- `CLOUDFLARE_API_TOKEN`

Текущая конфигурация и безопасные defaults адаптера:
- `CLOUDFLARE_AI_DAILY_NEURON_BUDGET=8000` (общий потолок из 10 000 Neurons/day аккаунта);
- `CLOUDFLARE_TEXT_DAILY_NEURON_BUDGET=4000` и `CLOUDFLARE_IMAGE_DAILY_NEURON_BUDGET=4000` (раздельные purpose caps);
- `CLOUDFLARE_TEXT_ENABLED=false` остаётся безопасным default: лимит для текста зарезервирован, но text inference выключен до отдельной операторской проверки.

Счётчик реализован общей атомарной SQLite-транзакцией для text inference и image generation. Он защищает параллельные операции и перезапуски при использовании одного и того же DB-файла, но не доказывает координацию между разными Render instances. До появления подтверждённого shared store держать Cloudflare text inference выключенным и не масштабировать его на несколько независимых SQLite-файлов. Fail closed при недоступности/ошибке ledger. Никаких запросов к платным моделям. Не включать feature в production до проверки Workers AI Write permission и бюджета.

### F. Gemini compliance gate

Не включать Gemini API в активный каталог/очередь для обычных пользователей до compliance approval. Если владелец проекта не может документально подтвердить все применимые условия, provider останется disabled. Не просить у пользователя/разработчика Google secret в открытом сообщении и не публиковать его в GitHub. Не добавлять Google grounding (отдельная платная функция) неявно.

### G. Multi-agent orchestration

Отдельно назначать модели для:
- planner;
- programmer;
- research scout;
- file analyst;
- editor;
- presentation;
- visual reviewer;
- independent result reviewer.

Роль агента должна выбирать специализированную очередь, а не просто `models.slice(1,3)`. Не включать агента для простых запросов; не давать дополнительным агентам доступ к инструментам, если эти права явно не нужны. Worker и reviewer по возможности должны быть разными провайдерами. При неуспехе агента продолжать основной запрос.

## Тесты и приёмка

1. Unit tests на каждую цепочку и точный порядок.
2. Capability tests: vision/video/text/tool requirements exclude unsupported models.
3. Pricing tests: OpenRouter only zero price + `:free`; any unknown/nonzero charge excluded.
4. Cloudflare tests: model allowlist, auth errors, budget, concurrency, daily reset UTC, shared count with image generation, Redis outage, paid model denial.
5. Gemini compliance tests: default disabled until operator-controlled explicit approval and eligibility; no accidental enable due key presence or fallback.
6. Provider failover tests for 401/402/403/404/429/5xx/timeouts/empty/malformed/stream refusal.
7. Task-classification tests in Russian and English, including mixed task/media.
8. Agent role routing tests ensure the correct specialised queues.
9. Benchmark using identical prompt set and controlled settings; blind review; at least three repeats per task/model; report quality dimensions, latency, success rate, timeouts, rate limits, output validity. Mark missing/unsupported samples. Do not mix external benchmark methodologies.
10. Tests must not consume production secrets or send test prompts to paid providers. Use staging and mocks first.
11. Full project tests, UI tests, release checks, secret scan and dependency audit.
12. Keep PR #75 open; create a separate PR from this branch after implementation and checks. No merge or production deploy without explicit approval.

Acceptance criteria:
- Every supported task has a traceable ranked chain and reason for each candidate.
- Gemini/DeepSeek are not hardcoded as universally tied; their order is task-specific and supported by benchmark evidence.
- All available free OpenRouter models are discovered dynamically but only enter a chain if free price and capability checks pass.
- Cloudflare models appear as a distinct provider with shared Neurons budget and fail-closed limits.
- Paid and compliance-gated routes cannot be reached through browser-supplied values.
- No changes to images, voice, file generators, chat history, UI, authentication, or billing outside explicit integration requirements.
- No secret values in Git history, CI logs, prompt logs, screenshots or documentation.

## References

- Google Gemini API Additional Terms: https://aistudio.google.com/docs/terms
- Gemini 4 Hydrogen model card: https://deepmind.google/models/model-cards/gemini-4-hydrogen/
- Gemini Hydrogen API guide: https://docs.cloud.google.com/gemini/platform/models/guides/gemini-4-hydrogen
- DeepSeek V4.1 Flash 1214 model card: https://huggingface.co/deepseek-ai/DeepSeek-V4.1-Flash-1214
- OpenRouter DeepSeek V4.1 Flash 1214: https://openrouter.ai/deepseek/deepseek-v4.1-flash-1214:free
- OpenRouter Nemotron 3 Ultra: https://openrouter.ai/nvidia/nemotron-3-ultra-550b-a55b:free
- OpenRouter Nemotron 3.5 Super VL: https://openrouter.ai/nvidia/nemotron-3.5-super-vl:free
- OpenRouter GLM-5.3: https://openrouter.ai/z-ai/glm-5.3:free
- OpenRouter Flint 1.1: https://openrouter.ai/recursive/flint-v1.1:free
- OpenRouter Muse Ember 1.1: https://openrouter.ai/meta/muse-ember-1.1:free
- OpenRouter Gemma 4 26B A4B: https://openrouter.ai/google/gemma-4-26b-a4b-it:free
- Cloudflare GLM-4.7 Flash: https://developers.cloudflare.com/workers-ai/models/glm-4.7-flash/
- Cloudflare Gemma 4 26B A4B: https://developers.cloudflare.com/workers-ai/models/gemma-4-26b-a4b-it/
- Cloudflare Workers AI pricing: https://developers.cloudflare.com/workers-ai/platform/pricing/
- Cloudflare Workers Free models changelog: https://developers.cloudflare.com/changelog/post/2026-07-28-models-require-workers-paid/
