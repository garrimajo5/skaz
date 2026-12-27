import assert from 'node:assert/strict';

export async function holdCatalogSearch(page,field,result,frame){
 const query=await field.inputValue();
 let requests=0;
 const count=req=>{
  const url=new URL(req.url());
  if(url.pathname==='/api/catalog'&&url.searchParams.get('q')===query)requests++;
 };
 page.on('request',count);
 try{
  await holdEnter(page,field,async()=>{
   await result.waitFor();await frame();
   assert.equal(requests,1,'One catalog search per Enter press');
  });
 }finally{page.off('request',count);}
}

// Assert each repeat, since an even number of toggles can hide a flicker.
export async function holdEnter(page,control,check){
 await control.focus();
 try{
  for(let i=0;i<4;i++){
   await page.keyboard.down('Enter');
   await check();
  }
 }finally{await page.keyboard.up('Enter');}
}
