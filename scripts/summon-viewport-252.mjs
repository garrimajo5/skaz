import assert from 'node:assert/strict';

export const frame=page=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));

export async function resizeVisibleArea(page,height,offsetTop,event='resize'){
 await page.evaluate(([height,offsetTop,event])=>{
  for(const [key,value] of Object.entries({height,offsetTop})){
   if(value==null)delete visualViewport[key];
   else Object.defineProperty(visualViewport,key,{value,configurable:true});
  }
  visualViewport.dispatchEvent(new Event(event));
 },[height,offsetTop,event]);
 await frame(page);
}

export async function assertEditorFocus(target){
 const state=await target.evaluate(el=>{
  const v=visualViewport,box=el.getBoundingClientRect();
  const label=el.closest('label');
  const top=label?.getBoundingClientRect().top??box.top;
  const hit=rect=>el.contains(document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2));
  let caption=true;
  if(label){
   const text=document.createRange();
   text.selectNodeContents(label.firstChild);
   const r=text.getBoundingClientRect();
   caption=label.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
  }
  return {id:el.id||el.name,focus:el===document.activeElement,top:top-v.offsetTop,
   bottom:v.offsetTop+v.height-box.bottom,hit:hit(box),caption};
 });
 assert.ok(state.focus&&state.hit&&state.caption&&state.top>=0&&state.bottom>=0,JSON.stringify(state));
}
