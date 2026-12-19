# Pongy AI — checkpoint / handoff
Дата: 2026-12-15
Статус: работа приостановлена по просьбе пользователя. Ничего не публиковать до отдельной команды.

## Рабочее окружение
- Репозиторий: Pongy-AI-Dev/Pongy-AI
- Рабочая папка: C:\Users\User\pongy-ai\work\pr72-deepseek-1214
- Ветка: feat/deepseek-1214-free-catalogue-20261215
- HEAD / база рабочей ветки: 35511de — docs: record PR #70 production verification
- На момент паузы: 23 tracked-файла изменены, изменений ещё нет в коммите; diff не содержит ошибок форматирования по git diff --check.
- Публикаций, push, merge и Render deploy для этих изменений НЕ выполнялось.
- Не делать reset/clean/rebase и не заменять эту папку старой рабочей копией: все незакоммиченные правки сохранены здесь.

## Что сделано в этой сессии

### AI / модели
- В lib/ai.js исправлено резервирование слота общего openrouter/free: он занимает отдельный слот только если после прямых маршрутов остаётся больше одной попытки. Исправлялись случаи, когда при MAX_AI_ATTEMPTS=1 generic fallback вытеснял конкретную бесплатную модель, в том числе в коротком Code-запросе.
- В каталог и пример benchmark targets добавлен отдельный маршрут deepseek/deepseek-v4.1-flash-1214:free.
- Публичная запись 1214-модели помечена как candidate, attempts: 0; score, quality, категории, dimension scores и metrics — null. Реальный benchmark для неё НЕ запускался, показатели не придуманы.
- В пользовательском селекторе удалены отдельные профили Pongy Reasoning / Code / Vision; оставлены Pro, Flash, Pongy 2 Free и legacy 1.9 Free. Старые сохранённые значения reasoning/coding/vision нормализуются к Standard.
- Убран UI-блок «Другие бесплатные модели» и текстовая заглушка «Выбранная модель»; активная подпись должна показывать название профиля Pongy.

### Интерфейс / навигация
- Исправлен переход «Новый чат» из раздела заметок: перед созданием чата выполняется переход в chats; раньше обработчик создавал заметку.
- Перемещён поиск к верху sidebar; подпись укорочена до «Поиск».
- Library и Archive перенесены в верхнюю навигацию под созданием проекта, выше Overview; добавлены переводы подписей RU/EN.
- Общие размеры и выравнивание кнопок чата/заметки/проекта и ширина sidebar приведены к единому виду; добавлена отдельная логика для collapsed и mobile-layout.
- Исправлены стили кнопок «Размышления» / «Поиск»: текст и иконки должны иметь читаемый цвет без отдельного белого прямоугольника за текстом.
- Перенесён disclaimer за пределы input/composer и центрирован; убрана точка в конце подписи.
- Поправлены позиция крестика у предупреждения о мощности и ширина/скругления селектора моделей; варианты режима размышления организованы в компактную сетку.
- Уведомления вставляются в шапку sidebar и используют один класс размеров с соседними кнопками.
- Круглая поддержка увеличена на ПК, на мобильном поднята выше composer, чтобы не перекрывать «Отправить»; убрано перетаскивание панели и боковая drag-ручка режимов, оставлены кнопки-переключатели.
- Добавлен экран с плавным переходом при применении языка и темы.
- В окне создания проекта две команды импорта объединены под кнопкой «Загрузить» с компактным меню «Выбрать файлы» / «Импортировать папку».

### Заметки / модерация / voice
- В заметках повторный клик по spoiler-свойству снимает blur; «Обычный текст» оборачивает выделение в span с нейтральным стилем.
- Исправлено название Library в workspace-тексте.
- В developer settings добавлен явный заголовок «Модерация» и исправлен вызов helper для пустого состояния очереди: текст и CSS-класс передаются в правильном порядке.
- Voice mode: распознанный текст теперь виден в поле ввода во время диктовки; после отправки live turn поле очищается. До этого transcript callback не показывал текст в composer, хотя voice-mode продолжал слушать/отправлять.
- В CSS настройки поднимаются выше sidebar, sidebar скрыт от pointer events, пока открыт settings modal.

## Проверки

Успешные:
- Focused AI routing / DeepSeek: 39/39 тестов (tests/ai-performance.test.js, tests/deepseek.test.js).
- Voice Live UI: 84/84 assertions (node tests/voice-mode-ui.cjs), включая видимость live transcript, отсутствие преждевременной отправки interim-текста, одиночную отправку финальной фразы, очистку composer, озвучку ответа, возврат к listening, обычную диктовку, mobile/desktop layout.
- Notes API/normalization: 6/6 (node --test tests/notes.test.js).
- JS syntax checks прошли без ошибок для изменённых lib/ai.js, public/ai-choice-policy.js, public/app.js, public/notes.js, public/notifications.js, public/settings-panel.js, public/support-chat.js, public/workspaces.js, tests/model-selector-ui.cjs, tests/voice-mode-ui.cjs.
- git diff --check: exit 0.
- В момент паузы не обнаружено работающих процессов, чья командная строка ссылается на данную рабочую папку. Тестовые процессы завершены.

Не завершено / требует повторного запуска:
- node tests/workspace-ui.cjs завершился с exit code 1; доступный лог не сохранил конечную причину. Последний видимый лог — успешный GET API около 20 секунд. Перезапустить первым делом и разобрать failure.
- Полный набор тестов проекта после этих UI-правок НЕ запускался.
- Нужно отдельно повторить tests/model-selector-ui.cjs вместе с model-policy / choice-policy / routing tests и сверить актуальные fixtures/ожидаемое число каталога.
- Нужен свежий браузерный визуальный проход со скриншотами: sidebar order/collapsed, Library, Archive, support panel, settings modal layering, RU/EN, wide desktop и mobile portrait/landscape.
- Изменения spoiler/plain/resize в редакторе заметок пока не покрыты полноценным browser-selection тестом.
- Модерация проверена по коду и существующим API hook, но не проверена на реальном админ-аккаунте/живых жалобах.
- Переключение тем/языков и все responsive изменения требуют отдельной визуальной проверки.
- Остальные пользовательские пункты из большого списка — полные переводы всех языков, иконки/анимации во всех разделах, plugin Motion, полный редизайн поддержки и Developer settings, auto-moderation, обработка retry/timeouts во всех AI actions, фактическое улучшение accuracy/web research, Smart PC installer, PongX trim crash, native/device actions, iOS/Android/Windows упаковка — этой сессией не закрыты.

## Продолжить завтра

1. Открыть именно эту папку и выполнить:
   powershell
   Set-Location 'C:\Users\User\pongy-ai\work\pr72-deepseek-1214'
   git status --short --branch
   git diff --check
2. Перезапустить node tests/workspace-ui.cjs, сохранить полный лог и починить причину падения.
3. Запустить node tests/model-selector-ui.cjs и набор model-policy / ai-choice-policy / model-profile-routing / DeepSeek tests.
4. Сделать скриншоты реальных desktop/mobile состояний и сверить все перенесённые элементы по визуальному результату.
5. Потом идти по оставшемуся списку, не объявляя незапущенные проверки успешными.
6. Перед любым commit/PR/deploy снова сверить diff, полный CI и пользовательское требование дождаться зелёных проверок.

## Сохранение и безопасность
- Это локальный checkpoint, а не публикация.
- Не считать 1214-модель реально протестированной: OpenRouter target только внесён в конфигурацию benchmark, реальных запросов/оценок нет.
- Прямой DeepSeek API ранее возвращал в production HTTP 402 AI_PROVIDER_BALANCE; не повторять billable API calls и не включать платный маршрут без отдельного разрешения/баланса.
- Не менять production env и не деплоить до проверки полного diff и прохождения CI.

 
---

## Дополнение: checkpoint 2026-12-16

### Новые мобильные правки
- В `public/support-chat.js` исправлено размещение `#directSupportLauncher`: при ширине до 700 px он находится в `#topbar .tb-actions` справа сверху; на широком экране возвращается в контейнер плавающей поддержки. Перестановка синхронизируется с resize и orientationchange.
- В `public/chat-refresh.css` для мобильной шапки до 700 px поддержка оформлена как обычная прозрачная иконка без плавающей круглой кнопки. Значок «Скачать приложение» также стал только иконкой, без текста, цветной заливки и рамки; aria-label и title сохраняют доступное название.
- Десктопный плавающий значок поддержки скрывается на время активных voice controls, чтобы не перекрывать кнопку остановки диктовки.
- Мобильный значок поддержки скрывается только при открытом code/file preview; при обычном чате остаётся справа сверху.
- Исправлено взаимодействие мобильного предпросмотра: `body.preview-open #workspacePreview{pointer-events:auto!important}` сохраняет кликабельность панели, хотя основной чат при открытом preview не принимает клики.
- В `public/index.html` cache-busting обновлён для `chat-refresh.css` и `support-chat.js`.
- В `tests/support-ui.test.js` обновлены устаревшие assertions по модели и добавлены проверки responsive placement, icon-only controls, voice overlap и preview interactivity.

### Проверки 2026-12-16
Успешные:
- Focused AI/model/download/support suite: **46/46** (support-ui, app-downloads, ai-choice-policy, model-policy, model-profile-routing, DeepSeek).
- `node tests/model-selector-ui.cjs`: **22 assertions passed**.
- `node --test tests/support-ui.test.js` после финальных CSS-правок: **5/5**.
- `node tests/workspace-ui.cjs` после исправлений voice overlay и preview pointer events: **43/43 assertions passed**.
- `node --check public/support-chat.js`, `node --check public/app.js`, `git diff --check`: exit 0.
- Последний git status: ветка `feat/deepseek-1214-free-catalogue-20261215`; **25 tracked files modified**, handoff note untracked. Все локальные изменения, не коммитились.
- Публикаций, push, merge и Render deploy не было.

Не считать проверенным:
- Визуальный просмотр реального браузера на телефоне/десктопе со скриншотами для мобильных иконок ещё не выполнен. Браузерный Workspace UI сценарий прошёл, но он не является полным screenshot QA всех разделов.
- Полный набор тестов проекта и полный GitHub CI не запускались.
- Новый OpenRouter DeepSeek 1214 остаётся benchmark candidate с attempts: 0; живые вызовы модели/оценки не проводились.

### Следующий шаг
1. Продолжить визуальную проверку desktop/mobile, в первую очередь mobile portrait/landscape (ширина 390 px и ширина <=700 px), верхняя правая панель, состояния auth/guest/logged-in и окно поддержки.
2. Проверить, что порядок кнопок в узкой панели не вызывает горизонтального переполнения; проверить доступность клика по значкам и открытие/закрытие download modal/support panel.
3. Затем продолжить оставшиеся пункты handoff; не публиковать до отдельной команды и зелёного CI.


### Дополнение 2026-12-16 — окончательная проверка мобильных иконок и полного тестового прогона

- В `public/support-chat.js` общий responsive handler теперь перемещает поддержку в `#topbar .tb-actions` на ширине до 700 px и возвращает её в desktop dock на широком экране. Тот же handler включает icon-only стиль кнопки загрузки; при возвращении на desktop inline overrides снимаются.
- В `public/downloads.js` синхронизируется icon-only режим после построения/смены подписи и при resize; SVG остаётся видимым, текст визуально скрыт, `aria-label` и `title` сохраняются.
- Cache-busting `downloads.js` обновлён на `mobile-download-icon-2026-12-16`; CSS/Support JS cache-busting — `mobile-toolbar-icons-2026-12-16` и `mobile-toolbar-2026-12-16`.
- На мобильной кнопке отключён переход старого заполненного CTA-фона, из-за которого computed style оставался акцентным во время смены ширины.
- Playwright Workspace UI пройден: **46 assertions passed**. Включает viewport 390×844: поддержка в верхнем правом toolbar, размер 36×36, прозрачный фон и accessible label; Download App 36×36, прозрачный фон, текст 0 px, SVG присутствует; дополнительно voice overlap, preview close, мобильный overflow и остальные workspace сценарии.
- `node --test tests/support-ui.test.js`: **5/5**. `node --check public/downloads.js`, `node --check public/support-chat.js`, `git diff --check`: exit 0.
- Ранее завершённый `npm run check`: **748 project files**, syntax checked **407 JS** и **16 JSON**, успешно.
- Полный `npm test`: **1232 tests, 1230 pass, 1 fail, 1 skipped**. Единственный fail оказался устаревшим benchmark assertion (не был включён новый 1214 ID и не разрешался честный `plan: "Free route"`). После обновления fixture/expectation `node --test tests/benchmark-runner.test.js`: **61/61 passed**. Полный `npm test` после этой коррекции заново не запускался — не помечать его как зелёный.
- Последний diff status: **27 tracked files modified**, handoff note untracked. Изменения локальные. Нет commit, push, merge, PR или Render deploy.
- Остаётся сделать обычный визуальный QA на реальном устройстве (390 px portrait/landscape, гость и авторизованный пользователь), проверить ручной клик по иконкам в браузере и дождаться полного GitHub CI до публикации.


### Локальный preview для ручной проверки
- Поднят отдельный экземпляр текущей рабочей ветки на порту **3100** через `npm run start:local`.
- URL на том же компьютере: `http://localhost:3100`.
- IPv4 компьютера в локальной сети: `192.168.1.100`; LAN preview URL: `http://192.168.1.100:3100`.
- Проверено: `/healthz` и главная страница возвращают HTTP 200 по localhost и по LAN IP.
- Отдельная временная БД: `C:\Users\User\AppData\Local\Temp\pongy-mobile-preview-20261216`; переменная `PONGY_DEVELOPER_EMAILS=preview@pongy.local` существует только в окружении preview-процесса.
- Локальная test developer session через localhost проверена: HTTP 200, developer=true.
- Защита оставлена loopback-only: на LAN IP `localDeveloperAuth=false`; реальный телефон не может получить локальную тестовую developer-сессию и откроет гостевой режим. Поэтому кнопку поддержки полностью проверять в Chrome DevTools на компьютере через localhost; на телефоне через LAN можно проверить мобильную раскладку в гостевом режиме и кнопку загрузки. Не ослаблять loopback-only проверку в сервере ради локального теста.
- AI provider is not configured in local preview; use this server for UI/layout validation only.
- Preview node process remains running on TCP 3100 (listener PID at last check: 10920 may be stale after restart; inspect `Get-NetTCPConnection -LocalPort 3100 -State Listen` before stopping). Stop only the preview listener when finished; do not touch the production Render service.


### 2026-12-16 — Plasmon / model catalogue follow-up

- User-facing profile names are now Boson, Lattice, Flux, Photon and Plasmon; Pongy 2.3 is a disabled Soon item. Benchmark labels and the initial chat model title were updated as well.
- Added PONGY_22_PLASMON_API_KEY, PONGY_22_PLASMON_BASE_URL, PONGY_22_PLASMON_MODEL and optional PONGY_22_PLASMON_TIMEOUT_MS server configuration. The base URL must be HTTPS and OpenAI-compatible. The key is never returned to the browser.
- Plasmon is visible to signed-in users but the server gates dispatch on the verified developer allowlist. /api/ai/models returns only a status for the special model; no secret or upstream host/model mapping is exposed.
- Plasmon is attempted first, then up to seven free fallback attempts. The Plasmon first-response budget defaults to 10 seconds; fallback first-token budget defaults to 8 seconds. Task profile and tool/image constraints still rank the fallback catalogue. Paid direct DeepSeek is excluded from this Plasmon fallback chain.
- The full original lib/config.js settings were restored before adding Plasmon fields; OpenRouter, mail, Google/GitHub OAuth and existing model settings remain intact.
- Verified locally: focused Plasmon routing/access, AI-choice policy, model-policy, model-profile routing and support UI tests passed; the model selector browser test passed 24 assertions after config restoration.
- Latest local verification: npm run check passed (753 files; 410 JavaScript and 16 JSON files syntax-checked); npm test passed with 1,237 tests passed, 0 failed and 1 skipped; model-selector UI 24 assertions; workspace UI 51 assertions; download UI 3 assertions. No commit, push, PR, merge or Render deploy has been performed. Plasmon cannot be live until the upstream service and exact model ID are provided/configured.
