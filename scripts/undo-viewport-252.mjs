import assert from 'node:assert/strict';

// The scrollbar gutter may be included in clientWidth. Test the actual hit area,
// not just the centre, without Playwright scrolling the undo button into view.
export async function undoPoint(page){
 const hit=await page.locator('#toast.show #undo').evaluate(async button=>{
  await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  const root=document.documentElement.getBoundingClientRect();
  const notice=button.closest('#toast').getBoundingClientRect();
  const r=button.getBoundingClientRect(),y=r.top+r.height/2;
  const reachable=[r.left+1,r.right-1].every(x=>button.contains(document.elementFromPoint(x,y)));
  return {x:r.right-1,y,reachable,width:r.width,height:r.height,
   left:notice.left-root.left,right:root.right-notice.right,
   screenLeft:notice.left,screenRight:innerWidth-notice.right,top:notice.top};
 });
 // Chromium may report 43.999992 px for a 44 px button inside a translated toast.
 const epsilon=0.0001;
 assert.ok(hit.reachable&&hit.width>=44-epsilon&&hit.height>=44-epsilon&&hit.left>=-1&&hit.right>=-1,JSON.stringify(hit));
 return hit;
}
