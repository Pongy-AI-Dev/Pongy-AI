# Trustindex и WinGet для Pongy AI

## Trustindex: публичная страница отзывов

Профиль Pongy AI создан в Trustindex: [отзывы Pongy AI](https://www.trustindex.io/reviews/pongy-ai.devs.surf).

Сейчас внешние площадки с отзывами не подключены и опубликованных отзывов нет. Поэтому Pongy AI **не подключает пустой виджет**, не показывает вымышленные оценки и не требует `TRUSTINDEX_WIDGET_ID`.

1. В основном интерфейсе ссылка **«Отзывы»** открывает публичную страницу Pongy AI на Trustindex в новой вкладке.
2. Страница `/reviews` кратко объясняет, что опубликованных отзывов пока нет, и содержит кнопку **«Оставить отзыв на Trustindex»**.
3. Trustindex сам принимает и публикует отзывы. Pongy AI не подменяет внешний рейтинг внутренними оценками.
4. Внутреннее окно оценки в приложениях — отдельная обратная связь: оценка 1–5 и необязательный комментарий сохраняются в базе Pongy AI и отправляются на почту поддержки. Это не публикуется автоматически в Trustindex.

При появлении реального внешнего источника отзывов подключение виджета можно пересмотреть отдельно. До этого не добавляйте `TRUSTINDEX_WIDGET_ID` в Render и не вставляйте сторонний loader вручную.

## WinGet: пакет Windows

### Предлагаемый идентификатор

Предлагаемый PackageIdentifier: `PongyAI.PongyAI`. Проверка установленным WinGet `winget search --id PongyAI.PongyAI --exact` не нашла пакет, а проверка пути `manifests/p/PongyAI/` в публичном `microsoft/winget-pkgs` не нашла существующую запись. Это предварительная проверка, а не резервирование: ID становится официальной записью после принятия pull request сопровождающими репозитория.

### Что уже подготовлено

Черновой multi-file manifest версии 0.29.6 находится в `packaging/winget/manifests/p/PongyAI/PongyAI/0.29.6/` и состоит из трёх файлов: version, defaultLocale и installer. Поля Publisher, PackageName, ProductCode, размер и SHA-256 взяты из фактического MSI 0.29.6. Локальная команда `winget validate .\packaging\winget\manifests\p\PongyAI\PongyAI\0.29.6` уже прошла.

### Что требуется перед отправкой

1. Сначала опубликовать Pongy AI 0.29.6 и проверить, что версионная HTTPS-ссылка на MSI открывается без авторизации, возвращает именно файл 0.29.6 и его SHA-256 совпадает с installer YAML. Сейчас production ещё раздаёт 0.29.5; URL MSI 0.29.6 пока возвращает 404, поэтому отправлять текущий манифест рано.
2. Решить вопрос постоянного домена для установщика. Текущий `devs.surf` не принадлежит владельцу Pongy AI и не управляется его DNS. Политика WinGet требует URL из официального источника издателя, который можно обнаружить с официального сайта; сторонний или неподконтрольный домен может провалить проверку домена. Перед постоянной публикацией нужен стабильный адрес под доменом/хостом, который издатель вправе контролировать и поддерживать.
3. После появления окончательного URL обновить `InstallerUrl`, заново вычислить SHA-256 командой `winget hash <путь-к-msi>` и выполнить `winget validate .\packaging\winget\manifests\p\PongyAI\PongyAI\0.29.6`.
4. Проверить поведение MSI на чистой Windows Sandbox: установка без интерактивных вопросов, запуск, обновление поверх предыдущей версии и штатное удаление. Подпись Authenticode сейчас не является блокером по решению издателя, но это не отменяет проверок Microsoft и антивирусных сканирований.
5. Создать fork `microsoft/winget-pkgs`, перенести туда только три YAML-файла в `manifests/p/PongyAI/PongyAI/0.29.6/` и отправить отдельный Pull Request. В community repository запрещены singleton manifests; одна заявка должна описывать одну версию пакета. Не добавляйте код приложения, бинарники или README в manifest PR.
6. Дождаться CI и модерации. После принятия проверить `winget search --id PongyAI.PongyAI --exact`, `winget show PongyAI.PongyAI`, а затем установить пакет через WinGet и проверить обновление/удаление.

Официальные правила Microsoft:
- [Create your package manifest](https://learn.microsoft.com/en-us/windows/package-manager/package/manifest) — поля и способы создания manifest, включая WinGetCreate.
- [WinGet community repository policies](https://github.com/microsoft/winget-pkgs/blob/master/doc/Policies.md) — multi-file manifests, silent install и официальные URL издателя.
- [WinGet validation](https://github.com/microsoft/winget-pkgs/blob/master/doc/Validation.md) — проверка домена InstallerUrl и доступности установщика.

Важно: локальная проверка YAML не резервирует PackageIdentifier и не гарантирует принятие Microsoft. До публикации 0.29.6 и решения вопроса с контролируемым доменом пакет остаётся подготовленным черновиком.