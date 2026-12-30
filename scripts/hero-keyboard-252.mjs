import assert from 'node:assert/strict';

// Model an overlay keyboard without resizing the layout viewport.
export async function overlayKeyboard(page,open){
 if(!process.env.SKAZ_QA_KEYBOARD)return;
 const view=await page.evaluate(async open=>{
  const layout=innerHeight;
  if(open)Object.defineProperty(visualViewport,'height',{configurable:true,value:Math.floor(layout*0.56)});
  else delete visualViewport.height;
  visualViewport.dispatchEvent(new Event('resize'));
  await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
  const panel=document.querySelector('.hero-biography');
  return {layout,after:innerHeight,height:visualViewport.height,padding:panel.style.paddingBlockEnd};
 },open);
 assert.equal(view.layout,view.after);
 assert.equal(view.padding,open?(view.layout-view.height)+'px':'');
}