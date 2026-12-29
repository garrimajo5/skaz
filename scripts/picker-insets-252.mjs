import {frame,resizeVisibleArea} from './summon-viewport-252.mjs';

// Keep the original search flow runnable on engines without cutout emulation.
export async function withPickerInsets(page,run){
 const session=await page.context().newCDPSession(page);
 const inset=async insets=>{
  await session.send('Emulation.setSafeAreaInsetsOverride',{insets});
  await frame(page);
 };
 try{
  try{
   await inset({});
  }catch(error){
   if(!/Emulation\.setSafeAreaInsetsOverride.*wasn't found/.test(error.message))throw error;
   console.warn('SKIP picker cutouts: Emulation.setSafeAreaInsetsOverride unavailable');
   return;
  }
  try{
   await run(inset);
  }finally{
   await resizeVisibleArea(page,null,null);
   await inset({});
  }
 }finally{
  await session.detach();
 }
}
