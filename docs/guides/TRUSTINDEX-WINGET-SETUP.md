# Trustindex и WinGet для Pongy AI

## Trustindex: подключение отзывов

Подключение выполняется в аккаунте владельца Trustindex. Публичный Widget ID не является паролем или API-ключом; остальные ключи и данные доступа не нужно отправлять в чат.

1. Откройте [Trustindex](https://admin.trustindex.io/) и войдите в аккаунт. В разделе **Connect platforms** проверьте, что источник, из которого должны отображаться отзывы (например, Google, Facebook или Tripadvisor), уже подключён и доступен.
2. Перейдите в **Widget Configurator → Review Widgets → Add**. Выберите макет. Для Pongy AI подойдёт компактный **Slider** или **Grid**. Затем выберите стиль и откройте настройки виджета.
3. Настройте **Main Settings**: при необходимости фильтр по звёздам и тегам, язык, формат даты и отображаемое имя. В дополнительных настройках проверьте количество, порядок и длину отзывов, навигацию и частоту обновления. Смотрите на предпросмотр, в том числе в узком мобильном варианте. Показывайте только реальные отзывы из подключённого источника.
4. Нажмите **Save and get code** (в окне кода выберите HTML/JavaScript embed code, а не WordPress shortcode). Найдите строку вида `https://cdn.trustindex.io/loader.js?111fa111950c622dern267v531`. Скопируйте только значение после `?` — без адреса, кавычек, HTML и тега `<script>`. Это и есть Widget ID. В Pongy AI допустим ID длиной 16–64 символа из латинских букв, цифр, `_` или `-`.
5. В Render откройте **pongy-server → Environment** и добавьте переменную `TRUSTINDEX_WIDGET_ID`. Вставьте только Widget ID. Сохраните изменения; сама интеграция заработает после развёртывания коммита с поддержкой Trustindex. Не включайте сторонний loader вручную в HTML: Pongy AI сам загружает его после нажатия посетителя.
6. После публикации откройте `https://pongy-ai.devs.surf/reviews`, нажмите кнопку загрузки отзывов и проверьте, что отобразились ожидаемый источник, язык и фильтры. Проверьте настольный и мобильный вид, а также работу при повторном открытии страницы.

Уже реализовано в Pongy AI: валидация ID, публичный конфиг без секретов, CSP allowlist только для CDN Trustindex, отложенная загрузка по клику и ссылка на политику конфиденциальности. Пока Widget ID не задан, сторонний код не загружается и фиктивные отзывы не показываются.

Официальные инструкции Trustindex:
- [A Complete Guide to Review Widgets](https://www.trustindex.io/a-complete-guide-to-review-widgets/) — создание, макеты, стиль, фильтры и Save and get code.
- [How to insert your widget’s code into your site](https://www.trustindex.io/how-to-insert-your-widgets-code-into-your-site/) — получение embed code и место ID в loader URL.
- [Widget for Any Website Platform](https://www.trustindex.io/platforms/) — подключение источника отзывов и общий процесс.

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