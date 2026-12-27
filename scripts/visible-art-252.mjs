// The art loader is lazy. Only require images listed in the fixture's
// manifest and intersecting the viewport, including nested scrollports.
export async function visibleArt(page,ids){
 return page.evaluate(async ids=>{
  const known=new Set(ids);
  const nodes=[...document.querySelectorAll('[data-skaz-art]')].filter(n=>known.has(n.dataset.skazArt));
  if(!nodes.length)return [];
  const visible=await new Promise(resolve=>{
   const observer=new IntersectionObserver(entries=>{
    observer.disconnect();
    resolve(entries.filter(e=>e.intersectionRect.width&&e.intersectionRect.height).map(e=>e.target));
   });
   nodes.forEach(n=>observer.observe(n));
  });
  return Promise.all(visible.map(async node=>{
   const img=node.querySelector('img');
   const {x,y,width,height}=node.getBoundingClientRect();
   const ready=Boolean(img?.complete&&img.naturalWidth&&node.classList.contains('skaz-art-loaded'));
   if(ready)await img.decode();
   return {id:node.dataset.skazArt,ready,x,y,width,height};
  }));
 },ids);
}

export async function waitForVisibleArt(page,ids){
 const deadline=Date.now()+5000;
 let pending;
 do{
  const images=await visibleArt(page,ids);
  pending=images.filter(i=>!i.ready);
  if(!pending.length)return images;
 }while(Date.now()<deadline);
 throw Error('Missing visible illustrations: '+pending.map(i=>i.id).join(', '));
}
