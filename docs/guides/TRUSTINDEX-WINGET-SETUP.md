# Trustindex и WinGet для Pongy AI

## Trustindex: подключение отзывов

1. Войдите в [Trustindex](https://admin.trustindex.io/). В мастере настройки или меню **Widget Configurator** подключите источник отзывов, которым вы действительно управляете (например, Google Business Profile), и завершите выдачу необходимых разрешений.
2. Откройте **Widget Configurator → Review Widgets → Add**. Выберите макет (для Pongy AI подойдёт компактный slider или grid), стиль и язык. Проверьте фильтр оценок/тегов, число и порядок отзывов, сохраните виджет.
3. После сохранения Trustindex покажет сгенерированный JavaScript-код. В нём найдите адрес вида `https://cdn.trustindex.io/loader.js?WIDGET_ID`. Нужна только строка ID после знака `?` — без `<script>`, кавычек, HTML и самого адреса. Допустимый формат для Pongy AI: 16–64 символа из `A-Z a-z 0-9 _ -`.
4. В Render откройте сервис **pongy-server → Environment** и добавьте переменную `TRUSTINDEX_WIDGET_ID`. Вставьте только сам ID. Это публичный идентификатор виджета, не API-ключ и не пароль. Не отправляйте в чат токены Trustindex или учётные данные.
5. После публикации версии Pongy AI с Trustindex откройте `https://pongy-ai.devs.surf/reviews`. Виджет загружается только после нажатия кнопки просмотра отзывов; проверьте, что загружаются именно ожидаемые отзывы и что страница корректно работает на телефоне и ПК.

В Pongy AI уже предусмотрены проверка формата ID, безопасный CSP allowlist для CDN Trustindex, отложенная загрузка по клику и ссылка на политику конфиденциальности. До настройки ID страница показывает пустое состояние, а не выдуманные отзывы. Код и настройки интеграции не требуют публикации API-секретов. Не добавляйте отзывы вручную, если они не принадлежат реальным клиентам.

Официальная инструкция Trustindex: [How to create review widgets](https://www.trustindex.io/how-to-create-review-widgets-for-your-website/).

## WinGet: пакет Windows

### Предлагаемый идентификатор

`PongyAI.PongyAI` — выбранный PackageIdentifier для пакета **Pongy AI**. Локальная команда `winget search --id PongyAI.PongyAI --exact` не нашла совпадения; соответствующая папка в `microsoft/winget-pkgs` также пока отсутствует. Это предварительная проверка, не бронирование ID: окончательная проверка выполняется при отправке PR.

### Что подготовлено

Черновой multi-file manifest версии 0.29.6 находится в `packaging/winget/manifests/p/PongyAI/PongyAI/0.29.6/`. В нём зафиксированы Publisher/PackageName из MSI, ProductCode `{E5968D17-4B28-46DA-A6B8-86762511C19E}`, SHA-256 текущего MSI и предполагаемый URL загрузки. Манифест привязан к фактическому файлу `Pongy-AI-0.29.6-windows-x64.msi`.

### Что сделать после публикации MSI

1. Убедитесь, что опубликованная ссылка `https://pongy-ai.devs.surf/downloads/Pongy-AI-0.29.6-windows-x64.msi` действительно отдаёт файл 0.29.6 и его SHA-256 совпадает со значением в installer YAML. До публикации PR #72 эта ссылка не обязана существовать в production.
2. Установите [WinGetCreate](https://github.com/microsoft/winget-create) либо используйте подготовленные YAML. Для локальной проверки выполните `winget validate .\packaging\winget\manifests\p\PongyAI\PongyAI\0.29.6`.
3. Создайте fork `microsoft/winget-pkgs`, перенесите туда только три YAML-файла в путь `manifests/p/PongyAI/PongyAI/0.29.6/` и откройте Pull Request. Не добавляйте в этот PR код приложения или README.
4. Дождитесь автоматической проверки манифеста и решения сопровождающих. После принятия проверьте `winget search --id PongyAI.PongyAI --exact`, затем `winget show PongyAI.PongyAI` и установку на чистой Windows Sandbox.

WinGet требует точный публичный URL установщика, SHA-256 и multi-file manifest (version, defaultLocale, installer). Microsoft автоматически проверяет PR и может проводить ручную проверку; наличие корректного YAML не гарантирует принятие пакета.

Важно для постоянной публикации: нынешний хост `devs.surf` не принадлежит владельцу Pongy AI. Microsoft ожидает, что установщик размещён непосредственно на сайте издателя. Перед отправкой package PR стоит закрепить стабильный адрес загрузки под контролируемым проектом доменом. Подпись MSI сейчас не ставится по решению издателя, но это не отменяет проверок установщика.

Официальные инструкции:
- [Create your package manifest](https://learn.microsoft.com/en-us/windows/package-manager/package/manifest)
- [Submit your manifest to the repository](https://learn.microsoft.com/en-us/windows/package-manager/package/repository)
- [WinGet community authoring guide](https://github.com/microsoft/winget-pkgs/blob/master/doc/Authoring.md)
