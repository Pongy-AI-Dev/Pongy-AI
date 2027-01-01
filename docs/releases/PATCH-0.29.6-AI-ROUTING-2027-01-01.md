# Патч 0.29.6 — AI-маршрутизация, надёжность и безопасность парсера

Дата: 01.01.2027
Область: серверный/source patch в рамках существующей ветки версии 0.29.6. Версия пакета не повышается; пересборка MSI/APK для этих серверных изменений не требуется.

## Изменения

- Добавлена маршрутизация по 11 классам задач с проверкой возможностей, контекста, доступности и нулевой цены кандидатов.
- Добавлен ограниченный адаптер Cloudflare Workers AI для серверного allowlist. Он выключен по умолчанию и использует общую SQLite Neurons-квоту вместе с генерацией изображений.
- Добавлены регрессионные тесты failover провайдеров: ошибки авторизации и прав, исчерпание квоты, model-specific throttling, upstream failures, сетевые тайм-ауты, пустые потоки и malformed SSE.
- Удалён граф зависимостей Cheerio/domutils; извлечение и sanitization HTML переведены на ограниченный parse5, обновлены регрессионные тесты.
- Добавлен изолированный SQLite backup/restore test: тестовая база восстанавливается во временный файл, открывается SQLite, проходит integrity_check и проверку синтетических записей через mock Firestore REST.
- Offline/notifications UI regression теперь проверяет восстановление сессии после offline reload по HTTP 200 от /api/me и фактическому скрытию auth screen; полный Chromium UI suite после фикса прошёл 82/82 suites.
- Обновлены внешний справочный snapshot Artificial Analysis и документы Pongy Benchmark. Внешние scores не являются внутренними результатами Pongy.

## Безопасность и публикация

- Gemini остаётся выключенным за явным compliance gate. Одного API-ключа недостаточно для активации.
- Платные OpenRouter и прямые платные DeepSeek маршруты остаются отключёнными. OpenRouter кандидаты должны проходить live-проверку цены free/zero-price.
- Cloudflare text inference по умолчанию отключён. Лимиты Neurons — консервативные серверные резервации, не подтверждённое измерение фактического расхода.
- Seed-порядок моделей предварительный до проведения Pongy Benchmark на одинаковом наборе задач, с повторами и слепой оценкой.
- Mock-тесты провайдеров и Firestore не подтверждают live-доступ, реальные IAM permissions или project quota. Такие проверки требуют отдельных non-production credentials и тестового проекта.
- Реализация не меняла production database, production secrets, OAuth, DNS или настройки сервисов.
- Source PR #78 автоматически объединён в main коммитом 49f36dc61fb61f86e429c61f1c950a54f5d6ffc8; package version остаётся 0.29.6. Это не означает публикацию приложения или подтверждение live deployment.
- Post-merge CI на main (run 53188767726) обнаружил WebKit-only regression: closing state снимался таймером 180 мс раньше CSS exit-анимации 300 мс. Fix находится в отдельном Draft PR #80 (340 мс cleanup + regression test); PR #80 пока не слит и ожидает полный GitHub CI.
- Build workflow создал PR #79 с Windows MSI и изменением download manifest; PR #79 оставлен Draft. Пока он не объединён, публичный release manifest на main не обновлён.
- В документации production Render указан auto-deploy при push в main. Фактический deployment после merge здесь не подтверждён: Render workspace не выбран, требуется подтверждение пользователя перед read-only проверкой.

Этот документ описывает source patch. PR #78 merged в main; считать patch развёрнутым/публично выпущенным можно только после отдельного подтверждения целевого deployment и публикации бинарных артефактов.
