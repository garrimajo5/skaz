# Следующие 43 ссылки на заклинания 2014 · Elemental Evil Player’s Companion

Проверяемый пакет для #77 продолжает выдачу ссылок после 42 записей PHB 2014. Для 43 заголовков готовы прямые ссылки на страницы PDF Wizards, размещённого по адресу 2016 года. На титульной странице издания указано март 2015 года. Редакция правил остаётся D&D 5e 2014. При свежем открытии PDF вернул HTTP 200 и прежний SHA-256. [PDF издателя](https://media.wizards.com/2016/downloads/DND/EE-Players-Companion.pdf) · [Инвентарь 43 заголовков](../eepc-spell-inventory-2014.md)

Воспроизведение связывает по исходному ID и кругу три закреплённых набора. Совпадают наблюдение, имя, ссылка прежнего PDF и статус цифровой строки XGE. Ссылка новой партии открывает точную страницу PDF EEPC. Цифровая выдача XGE подтверждает привязку наблюдения. При явном переходе игрок открывает текст именно указанной версии PDF. [Сверка цифровых указателей](../xge-eepc-spell-locators-2014.md) · [Пропуски в каталоге](../spell-catalog-gap-2014.md)

| Пример | Адрес источника |
| --- | --- |
| Create Bonfire | [PDF 2016, с. 17](https://media.wizards.com/2016/downloads/DND/EE-Players-Companion.pdf#page=17) |
| Erupting Earth | [PDF 2016, с. 17](https://media.wizards.com/2016/downloads/DND/EE-Players-Companion.pdf#page=17) |
| Whirlwind | [PDF 2016, с. 24](https://media.wizards.com/2016/downloads/DND/EE-Players-Companion.pdf#page=24) |

Следующий шаг подключит отдельный источник eepc-pdf-2016 к существующему контракту поиска. Идентификаторы используют префикс eepc-pdf-2016/ и исходный ID наблюдения. Фильтр передаёт `source=Elemental Evil Player’s Companion`, значение из `source.title`. Параметр выбирает ссылки этого PDF. Для любого внешнего результата применяется прежний отдельный вид, без действий книги и без предварительной загрузки PDF. Разрешённый адрес для этой партии строго совпадает с доменом, путём и страницей подтверждённого PDF. Ссылки не добавляют игровых карточек и описаний правил.

```sh
node --test tests/eepc-publisher-links-contract.test.mjs tests/eepc-spell-inventory.test.mjs tests/xge-eepc-spell-locators.test.mjs
```

[Исполняемая сверка](prototypes/eepc-publisher-links-77.mjs) построила 43 из 43 ссылок. Проверены три контрольные суммы и страницы примеров. Версии PDF и печатных правил разведены в профильной сверке. [Сравнение версий](../eepc-spell-inventory-2014.md#сравнение-описаний-двух-pdf)
