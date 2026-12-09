# Заклинания в Drums in the Marsh · #77

В официальном приключении D&D Adventurers League DDEX1-7 сверены 20 заклинаний от заговоров до 5-го круга. Все открываются в СКАЗ. В реестре записаны SHA-256 PDF, страницы и устойчивые ID. [Оригинал Wizards](https://media.wizards.com/2014/downloads/dnd/DDEX17DrumsintheMarsh.pdf) · [Реестр](../catalog/drums-in-the-marsh-spell-evidence-2014.json).

- С. 7 и 19 подтверждают свиток «Огненного шара». Его необычная редкость совпадает с базовой таблицей для 3-го круга на с. 242. [Приключение](https://media.wizards.com/2014/downloads/dnd/DDEX17DrumsintheMarsh.pdf#page=19) · [SRD 5.1](https://media.wizards.com/2023/downloads/dnd/SRD_CC_v5.1.pdf#page=242).
- С. 4 повторяет девять услуг из [The Scroll Thief](scroll-thief-spell-evidence-2014.md). С. 5 отдельно ссылается на «Оживление» и «Возрождение» в правилах восстановления между приключениями. [Услуги](https://media.wizards.com/2014/downloads/dnd/DDEX17DrumsintheMarsh.pdf#page=4) · [Восстановление](https://media.wizards.com/2014/downloads/dnd/DDEX17DrumsintheMarsh.pdf#page=5).
- С. 22 перечисляет девять заклинаний шамана ящеролюдов, в том числе «Терновый кнут» из дополнительного пакета PHB 2014. Только у этого шамана «Призыв животных» ограничен рептилиями. Его круги, СЛ и доступные формы принадлежат статблоку. В СКАЗ применяется общее описание заклинания. [Статблок приключения](https://media.wizards.com/2014/downloads/dnd/DDEX17DrumsintheMarsh.pdf#page=22).

Тест `node --test tests/drums-in-the-marsh-spells-2014.test.mjs` устанавливает проверенные пакеты в память, проверяет ID, редакцию, круг, текст и поиск, затем сопоставляет редкость со «Свитком заклинания».
