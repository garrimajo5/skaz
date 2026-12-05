# Открытые разделы кампании при конфликте сохранения · #252

[Текущий макет СКАЗ, Figma 288:3](https://www.figma.com/design/hskYV8FnfqELPW99dVMHXw/Skaz?node-id=288-3) и [проверки фокуса разделов](campaign-section-retry-252.md) требуют сохранять положение видимого управления во время ответа сервера.

На базе `79a5f3f9` игрок вводил урон из общей полосы на «Карте», в «Заданиях» или в «Журнале». Другая запись этой вымышленной игры вызвала настоящий 409. Поле и шапка остались на месте, но карта с выбранным местом, карточка задания или раскрытая исходная фраза сменились сообщением об ошибке.

Теперь после 409 уже открытые данные текущей игры остаются на экране. Можно найти место или задание в видимом списке и прочитать раскрытую фразу. Изменение места, задания или события ждёт сверки. Обычное подтверждение здоровья по-прежнему обновляет серверную ревизию и перечитывает раздел.

[До, карта](mounted-campaign-conflict-252/before-map-390.png) · [После, карта](mounted-campaign-conflict-252/after-map-390.png) · [После, задания](mounted-campaign-conflict-252/after-quests-820.png) · [После, журнал](mounted-campaign-conflict-252/after-journal-1180.png).

Edge подтвердил 9/9 сочетаний трёх разделов, размеров 390×844, 820×1180 и 1180×820 и трёх тем. Ещё 6/6 с крупным шрифтом и принудительными цветами на 320×568 и 700×212. Совпали шесть узлов и их координаты, сохранились фокус, выделение, раскрытие и прокрутка. Попытка урона `40 → 37` отклонена один раз. После сверки сохраняются серверные 39 и прежняя игра. Отдельно 9/9 обычных подтверждений действительно перечитали данные раздела, сохранили те же узлы и дали итог 37 хитов. [Замеры до и после](mounted-campaign-conflict-252/edge.json).

Node 271/271. Проверены локальный фильтр карты при конфликте, готовый список при конфликте той же игры, обновление после подтверждения и пропуск чужого контекста. В Edge 6/6 для прямого 403 и для 403 после повторной отправки очереди с прежним конфликтом 409. Старые места убраны, отказ не записал хиты. [Xiaomi Pad 6 #15](https://github.com/garrimajo5/skaz/issues/15) и [Chrome 94 #812](https://github.com/garrimajo5/skaz/issues/812) остаются отдельными проверками.

~~~sh
node scripts/verify-mounted-campaign-conflict-252.mjs ABSOLUTE_PLAYWRIGHT_PACKAGE_JSON REPORT_DIR
node scripts/verify-mounted-campaign-conflict-252.mjs ABSOLUTE_PLAYWRIGHT_PACKAGE_JSON REPORT_DIR --large-type
node scripts/verify-mounted-campaign-conflict-252.mjs ABSOLUTE_PLAYWRIGHT_PACKAGE_JSON REPORT_DIR --success
node scripts/verify-mounted-campaign-conflict-252.mjs ABSOLUTE_PLAYWRIGHT_PACKAGE_JSON REPORT_DIR --denied
node scripts/verify-mounted-campaign-conflict-252.mjs ABSOLUTE_PLAYWRIGHT_PACKAGE_JSON REPORT_DIR --denied-after-conflict
~~~

**Рефлексия QA и фронтенда.** Измерять внутренний результат отдельно от общей шапки. Стабильный фокус поля сам по себе не подтверждает, что под ним сохранились выбранное место и раскрытые записи.
