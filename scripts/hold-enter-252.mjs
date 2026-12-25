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
