const SkazCharacterBiography=(()=>{
 const fields=Object.freeze({
  alignment:'Мировоззрение',
  appearance:'Внешность',
  allies:'Союзники и организации',
  goals:'Цели',
  ideals:'Идеалы',
  bonds:'Привязанности',
  flaws:'Слабости',
  backstory:'Предыстория',
 });
 const limit=4000;
 function validate(field,value){
  if(typeof field!=='string'||!Object.hasOwn(fields,field))throw new Error('Неизвестный раздел листа');
  if(typeof value!=='string'||value.length>limit)throw new Error('Текст должен быть не длиннее '+limit+' символов');
  return value.replace(/\r\n?/g,'\n').trim();
 }
 return {fields,limit,validate};
})();
if(typeof module!=='undefined')module.exports=SkazCharacterBiography;
