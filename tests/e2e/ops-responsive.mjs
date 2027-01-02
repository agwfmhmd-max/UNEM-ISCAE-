import {read,closeBrowser} from './helpers.mjs';
import {loadApp} from './load-app.mjs';
import assert from 'node:assert/strict';
try{
 const pg=await loadApp(read('src/legacy/app.html'));
 await pg.waitForTimeout(2100);
 for(const lang of ['ar','fr']){
  for(const width of [320,390,768,1366]){
   await pg.setViewportSize({width,height:width<600?844:900});
   await pg.evaluate(l=>{closeAdminDashboard();setLanguage(l)},lang);
   await pg.waitForTimeout(250);
   const check=await pg.evaluate(()=>[document.documentElement.lang,document.documentElement.dir,document.documentElement.scrollWidth,innerWidth]);
   console.log('home',check);
   assert.equal(check[1],lang==='ar'?'rtl':'ltr');
   assert.ok(check[2]<=check[3]+1);
   if(process.env.CAPTURE&&[390,1366].includes(width))await pg.screenshot({path:process.env.CAPTURE+'/home-'+lang+width+'.png'});
   await pg.evaluate(()=>{currentUserRole='admin';document.querySelector('#admin-dashboard-overlay').classList.remove('hidden');adminDashHome();updateAdminDashboardCards()});
   for(const page of ['permissions','monitor','audit']){
    await pg.evaluate(async name=>{await adminDashOpen(name)},page);
    if(page==='permissions'){
      await pg.fill('.unem-ops input[type=email]','demo@fixture.invalid');
      await pg.click('.unem-ops form button',{timeout:2500});
      await pg.waitForSelector('.ops-grid',{timeout:2500});
      await pg.locator('.unem-ops .light').first().click({timeout:2000});
      const keys = await pg.evaluate(() => ADMIN_PERMISSIONS.map(([key]) => key));
      assert.equal(new Set(keys).size, 28);
      assert.equal(keys.length, 28);
      for (const key of ['manage_feedback','upload_memberships','view_memberships']) {
        assert.ok(keys.includes(key), key);
      }
      assert.equal(await pg.locator('.unem-ops input[type=checkbox]:checked').count(), keys.length);
      if(process.env.CAPTURE&&width===390)await pg.screenshot({path:process.env.CAPTURE+'/rights-'+lang+'.png'});
    }
    const content=await pg.evaluate(()=>{const el=document.querySelector('.unem-ops');return [el.dir,el.scrollWidth,el.clientWidth,el.getBoundingClientRect().right,el.getBoundingClientRect().left]});
    console.log(page,content);
    assert.equal(content[0],check[1]);assert.ok(content[2]>0&&content[1]<=content[2]+1);
   }
  }
 }
 assert.deepEqual(pg.errors,[]);
 console.log('PASS: 32 combinations');
}finally{await closeBrowser()}
