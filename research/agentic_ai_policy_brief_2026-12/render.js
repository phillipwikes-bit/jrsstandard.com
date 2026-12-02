const {chromium} = require('playwright');
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({deviceScaleFactor: 2});
  await p.goto('file://' + __dirname + '/brief.html', {waitUntil: 'networkidle'});
  await p.evaluate(() => document.fonts.ready);
  await p.pdf({path: __dirname + '/Who_Said_the_Agent_Could_Do_That_JRS_Policy_Brief.pdf', format: 'Letter', printBackground: true, margin: {top: 0, bottom: 0, left: 0, right: 0}});
  const figs = await p.$$('figure svg');
  const names = ['Graphic_Permission_Ladder.png', 'Graphic_Maria_Dispute_Timeline.png'];
  for (let i = 0; i < figs.length; i++) await figs[i].screenshot({path: __dirname + '/graphics/' + names[i]});
  await (await p.$('.cols')).screenshot({path: __dirname + '/graphics/Graphic_Five_Questions_and_Asks.png'});
  await (await p.$('.check')).screenshot({path: __dirname + '/graphics/Graphic_Company_Checklist.png'});
  const gaps = await p.$$eval('.page', ps => ps.map(pg => {
    const f = pg.querySelector('.foot').getBoundingClientRect().top; let m = 0;
    pg.querySelectorAll('*').forEach(e => { if (e.closest('.foot')) return; const r = e.getBoundingClientRect(); if (r.height > 0) m = Math.max(m, r.bottom); });
    return Math.round(f - m);
  }));
  console.log('gap above footer per page (px):', gaps);
  await b.close();
})();
