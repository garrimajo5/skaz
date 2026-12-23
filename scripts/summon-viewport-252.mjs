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
