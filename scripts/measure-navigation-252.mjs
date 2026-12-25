export function measure(buttons){
 return buttons.map(el=>{
  const nav=el.closest('nav'),area=nav.getBoundingClientRect();
  const b=el.getBoundingClientRect(),svg=el.querySelector('svg'),icon=svg.getBoundingClientRect();
  const text=document.createTreeWalker(el,NodeFilter.SHOW_TEXT),range=document.createRange(),lines=[];
  while(text.nextNode()){
   range.selectNodeContents(text.currentNode);
   for(const r of range.getClientRects())if(r.width&&r.height)lines.push(r);
  }
  const group=[icon,...lines],top=Math.min(...group.map(r=>r.top)),bottom=Math.max(...group.map(r=>r.bottom));
  const style=getComputedStyle(el);
  const clearance=style.outlineStyle==='none'?0:parseFloat(style.outlineWidth)+parseFloat(style.outlineOffset);
  return {
   key:el.dataset.page??'people',icon:svg.querySelector('use')?.getAttribute('href'),
   labelLeft:Math.min(...lines.map(r=>r.left)),labelRight:Math.max(...lines.map(r=>r.right)),
   named:lines.length>0,selected:el.getAttribute('aria-current')==='page',
   focused:el===document.activeElement&&el.matches(':focus-visible')&&style.outlineStyle!=='none',
   visible:Math.min(b.left-area.left,area.right-b.right,b.top-area.top,area.bottom-b.bottom)>=clearance-1
    &&el.contains(document.elementFromPoint(b.left+b.width/2,b.top+b.height/2)),
   centered:Math.abs((top+bottom-b.top-b.bottom)/2)<=2.5,
   inside:group.every(r=>r.left>=b.left-1&&r.right<=b.right+1&&r.top>=b.top-1&&r.bottom<=b.bottom+1),
   // Compare within the scrollable content, allowing the rail itself to scroll.
   rect:[b.width,b.height,b.left+nav.scrollLeft,b.top+nav.scrollTop,icon.x+nav.scrollLeft,icon.y+nav.scrollTop],
  };
 });
}
