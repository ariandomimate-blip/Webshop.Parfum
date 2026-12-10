const token=String(process.env.TELEGRAM_BOT_TOKEN||'').trim();
const botUsername=String(process.env.TELEGRAM_BOT_USERNAME||'Parfum_Webshop_Bot').replace(/^@/,'');
const publicBaseUrl=String(process.env.PUBLIC_BASE_URL||'https://webshop-parfum-i91u.onrender.com').replace(/\/$/,'');
const webhookSecret=String(process.env.TELEGRAM_WEBHOOK_SECRET||'').trim();
const adminChatIds=new Set(String(process.env.TELEGRAM_ADMIN_CHAT_IDS||process.env.TELEGRAM_ADMIN_CHAT_ID||'').split(',').map(x=>x.trim()).filter(Boolean));
const supportChatId=String(process.env.TELEGRAM_SUPPORT_CHAT_ID||'').trim();
const supportUsername=String(process.env.SUPPORT_USERNAME||'').replace(/^@/,'');
const adminUsernames=new Set(String(process.env.TELEGRAM_ADMIN_USERNAMES||'Lyca_Support').split(',').map(x=>x.trim().replace(/^@/,'').toLowerCase()).filter(Boolean));
let walletConfig={};
try{walletConfig=require('./payment_wallets.json')?.payment_wallets||{}}catch{}
const wallets={
  BTC:String(walletConfig.BTC||process.env.BTC_WALLET||''),
  SOL:String(walletConfig.SOL||process.env.SOL_WALLET||''),
  BNB:String(walletConfig.BNB_SMART_CHAIN||process.env.BNB_WALLET||process.env.BNB_SMART_CHAIN_WALLET_ADDRESS||'')
};
const orders=new Map(),sessions=new Map();let webshopViews=0;
let catalog={};
const money=n=>(Number(n||0)/100).toFixed(2).replace('.',',')+' €';
const SIZE='150 ml';
const sess=id=>{const k=String(id);if(!sessions.has(k))sessions.set(k,{lastOrder:null,pendingTx:null,checkoutStep:null,checkout:{},cart:{}});return sessions.get(k)};
const save=o=>(orders.set(o.orderNumber,o),o),get=id=>orders.get(String(id||'').trim())||null;
async function api(method,body={}){if(!token)return {ok:false,description:'TELEGRAM_BOT_TOKEN fehlt'};try{const r=await fetch('https://api.telegram.org/bot'+token+'/'+method,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});return await r.json()}catch(e){return {ok:false,description:e.message}}}
async function send(id,text,extra={}){return api('sendMessage',{chat_id:id,text,...extra})}
const cb=(text,data)=>({text,callback_data:data}),url=(text,u)=>({text,url:u});
async function loadCatalog(){try{const r=await fetch(publicBaseUrl+'/api/catalog',{cache:'no-store'});if(r.ok){const data=await r.json();if(data?.products)catalog=data.products}}catch(e){console.error('Catalog load failed:',e.message)}return Object.keys(catalog).length}
function mainKeyboardFor(id){const k=mainKeyboard();if(isAdmin(id))k.inline_keyboard.push([cb('🛡️ ADMINISTRATORPANEL','admin:stats')]);return k}
function mainKeyboard(){return {inline_keyboard:[[cb('🚀 START / HAUPTMENÜ','home')],[cb('🧴 332 PARFUMS','products:0')],[cb('🛒 WARENKORB','cart'),cb('🧾 BESTELLUNG','orders')],[cb('💳 ZAHLUNG / WALLETS','wallets')],[url('🌐 WEBSHOP ÖFFNEN',publicBaseUrl)]]}}
function productKeyboard(page=0){const ids=Object.keys(catalog).sort((a,b)=>Number(a)-Number(b));const size=10;const pages=Math.max(1,Math.ceil(ids.length/size));page=Math.max(0,Math.min(pages-1,Number(page)||0));const slice=ids.slice(page*size,page*size+size);const rows=[];for(let i=0;i<slice.length;i+=2){const row=[];for(const id of slice.slice(i,i+2)){const p=catalog[id];const label=(String(p.name||'ATG Parfum '+id).slice(0,20))+' · '+SIZE+' · '+money(p.price);row.push(cb(label,'add:'+id))}rows.push(row)}rows.push([cb('🛒 Warenkorb','cart')]);const nav=[];if(page>0)nav.push(cb('‹ Zurück','products:'+(page-1)));nav.push(cb((page+1)+' / '+pages,'products:'+page));if(page<pages-1)nav.push(cb('Weiter ›','products:'+(page+1)));rows.push(nav);return {inline_keyboard:rows}}
function cartKeyboard(id){const s=sess(id),entries=Object.entries(s.cart).filter(([pid,q])=>Number(q)>0);const rows=[];for(const [pid] of entries){const p=catalog[pid];if(p)rows.push([cb('➖','dec:'+pid),cb('➕ '+String(p.name).slice(0,20),'inc:'+pid),cb('🗑️','del:'+pid)])}rows.push([cb('🧹 Warenkorb leeren','clearcart')]);if(entries.length)rows.push([cb('🛒 KASSE','checkout')]);rows.push([cb('🧴 Parfums','products:0'),cb('🏠 Start','home')]);return {inline_keyboard:rows}}
function cartText(id){const s=sess(id);const entries=Object.entries(s.cart).filter(([pid,q])=>Number(q)>0);if(!entries.length)return '🛒 DEIN WARENKORB\n\nDer Warenkorb ist leer.';let total=0;const lines=entries.map(([pid,q])=>{const p=catalog[pid];const qty=Number(q);const sum=Number(p?.price||0)*qty;total+=sum;return '• '+(p?.name||'ATG Parfum '+pid)+' · '+SIZE+' · '+qty+' × '+money(p?.price||0)+' = '+money(sum)});return '🛒 ATG PARFUMS · WARENKORB\n\n'+lines.join('\n')+'\n\n💶 Gesamt: '+money(total)}
function checkoutStart(id){const s=sess(id);s.checkoutStep='name';s.checkout={};return send(id,'🛒 KASSE\n\nBitte gib deinen vollständigen Namen ein:',{reply_markup:{force_reply:true,input_field_placeholder:'Vor- und Nachname'}})}
function checkoutSummary(id){const s=sess(id);const entries=Object.entries(s.cart).filter(([pid,q])=>Number(q)>0);if(!entries.length)return null;let total=0;const items=entries.map(([pid,q])=>{const p=catalog[pid];const qty=Math.max(1,Math.min(20,Number(q)||1));const price=Number(p?.price||0);total+=price*qty;return{name:p?.name||'ATG Parfum '+pid,qty,price}});return {items,total}}
async function createBotOrder(id){
  const s=sess(id),summary=checkoutSummary(id);
  if(!summary)return send(id,'🛒 Dein Warenkorb ist leer.',{reply_markup:mainKeyboardFor(id)});
  const now=new Date();
  const orderNumber='ATG-'+Date.now().toString(36).toUpperCase();
  const o={orderNumber,invoiceNumber:'ATG-RE-'+orderNumber.slice(4),createdAt:now.toLocaleString('de-DE',{timeZone:'Europe/Berlin'}),customer:{name:s.checkout.name,email:s.checkout.email,address:s.checkout.address},telegramChatId:String(id),items:summary.items,total:summary.total,paymentStatus:'UNBEZAHLT'};
  const delivery=await sendOrder(o);
  if(!delivery.ok)return send(id,'⚠️ Deine Bestellung konnte noch nicht an den ATG-Administrator übermittelt werden. Bitte versuche es später erneut oder kontaktiere den Support.',{reply_markup:mainKeyboard()});
  s.lastOrder=o.orderNumber;s.checkoutStep=null;s.checkout={};s.cart={};
  await send(id,'✅ BESTELLUNG ERSTELLT\n\n'+invoiceText(o),{reply_markup:orderKeyboard(o)});
  await walletsSend(id,o);
  return o;
}
function orderText(o){return '🛒 ATG PARFUMS · NEUE BESTELLUNG\n\n🔢 Bestellnummer: '+o.orderNumber+'\n🧾 Rechnung: '+o.invoiceNumber+'\n📅 '+o.createdAt+'\n\n👤 KUNDE\n'+o.customer.name+'\n'+o.customer.address+'\n'+o.customer.email+'\n\n🧴 BESTELLUNG\n'+o.items.map(x=>'• '+x.name+' · '+SIZE+' · '+x.qty+' × '+money(x.price)).join('\n')+'\n\n💶 Gesamt: '+money(o.total)+'\n📌 Zahlungsstatus: '+o.paymentStatus+(o.transactionId?'\n🔗 TXID: '+o.transactionId:'')+(o.paidAt?'\n🕒 Bestätigt: '+o.paidAt:'')}
function invoiceText(o){return '🧾 ATG PARFUMS · RECHNUNG / BESTELLBESTÄTIGUNG\n\nRechnungsnummer: '+o.invoiceNumber+'\nBestellnummer: '+o.orderNumber+'\nDatum: '+o.createdAt+'\n\nKunde: '+o.customer.name+'\nAdresse: '+o.customer.address+'\nE-Mail: '+o.customer.email+'\n\n'+o.items.map(x=>'• '+x.name+' | Größe: '+SIZE+' | Menge: '+x.qty+' | '+money(x.price)+' / Stück').join('\n')+'\n\nGesamt: '+money(o.total)+'\nZahlungsstatus: '+o.paymentStatus+(o.transactionId?'\nTransaktions-ID / TXID: '+o.transactionId:'')+(o.paidAt?'\nBestätigt: '+o.paidAt:'')}
function orderKeyboard(o){const rows=[[cb('🧾 Rechnung','invoice:'+o.orderNumber)]];if(o.paymentStatus!=='BEZAHLT')rows.push([cb('💳 Wallets / QR-Codes','wallets:'+o.orderNumber)],[cb('🔗 TXID eingeben','txid:'+o.orderNumber)]);return {inline_keyboard:rows}}
async function walletsSend(id,o=null){await send(id,o?'💳 ZAHLUNG FÜR '+o.orderNumber+'\n\nGesamt: '+money(o.total)+'\nStatus: '+o.paymentStatus:'💳 ATG PARFUMS · ZAHLUNGS-WALLETS');for(const [coin,label,address] of [['BTC','₿ Bitcoin (BTC)',wallets.BTC],['SOL','◎ Solana (SOL)',wallets.SOL],['BNB','◆ BNB Smart Chain',wallets.BNB]])if(address){const r=await api('sendPhoto',{chat_id:id,photo:'https://api.qrserver.com/v1/create-qr-code/?size=420x420&margin=12&data='+encodeURIComponent(address),caption:label+'\n\n'+address+(o?'\n\nBestellung: '+o.orderNumber:'')});if(!r.ok)await send(id,label+'\n\n'+address)}}
async function sendOrder(o){
  // Keep the order available for the customer's /start=ORDER deep link,
  // even when no admin chat has been configured yet.
  save(o);
  const telegramUrl='https://t.me/'+botUsername+'?start='+encodeURIComponent(o.orderNumber);
  const supportUrl=supportUsername?'https://t.me/'+supportUsername:'';
  const recipients=[...new Set([...adminChatIds,...(supportChatId?[supportChatId]:[])])];
  if(!recipients.length)return {ok:true,adminRecipients:0,adminDeliveryPending:true,telegramUrl,supportUrl};
  let delivered=0;
  for(const id of recipients){
    try{
      const result=await send(id,orderText(o),{reply_markup:{inline_keyboard:[[cb('✅ Zahlung bestätigen','paid:'+o.orderNumber)]]}});
      if(result.ok)delivered++;
      else console.error('ATG admin notification failed:',result.description||'Telegram delivery failed');
    }catch(err){console.error('ATG admin notification failed:',err.message)}
  }
  return {ok:true,adminRecipients:delivered,adminDeliveryPending:delivered===0,telegramUrl,supportUrl};
}
function isAdmin(id,username=''){const x=String(id),u=String(username||'').replace(/^@/,'').toLowerCase();return adminChatIds.has(x)||x===supportChatId||(u&&adminUsernames.has(u))}
function adminPanelKeyboard(){return {inline_keyboard:[
 [cb('📊 ÜBERSICHT','admin:stats'),cb('👁 AUFRUFE','admin:views')],
 [cb('🧾 ALLE BESTELLUNGEN','admin:all')],
 [cb('🟡 UNBEZAHLT','admin:unpaid'),cb('🟢 BEZAHLT','admin:paid')],
 [cb('🔗 TXID / PRÜFUNG','admin:txids')],
 [cb('🔄 AKTUALISIEREN','admin:stats')]
]}}
function adminStatsText(){
 const all=[...orders.values()];
 const paid=all.filter(o=>o.paymentStatus==='BEZAHLT').length;
 const unpaid=all.filter(o=>o.paymentStatus!=='BEZAHLT').length;
 const tx=all.filter(o=>o.transactionId).length;
 const revenue=all.filter(o=>o.paymentStatus==='BEZAHLT').reduce((sum,o)=>sum+Number(o.total||0),0);
 return '🛡️ ATG PARFUMS · ADMINISTRATORPANEL\\n\\n📊 BESTELLUNGEN\\n• Gesamt: '+all.length+'\\n• 🟢 Bezahlt: '+paid+'\\n• 🟡 Unbezahlt: '+unpaid+'\\n• 🔗 TXID vorhanden: '+tx+'\\n\\n💶 Bezahlter Umsatz: '+money(revenue)+'\\n👁 Seitenaufrufe: '+webshopViews+'\\n\\nNur für Lyca_Support / autorisierte Administratoren.';
}
function adminOrdersText(filter='all'){
 const all=[...orders.values()].filter(o=>filter==='all'||(filter==='paid'?o.paymentStatus==='BEZAHLT':o.paymentStatus!=='BEZAHLT'));
 if(!all.length)return '🧾 Keine Bestellungen in dieser Kategorie.';
 return '🧾 BESTELLUNGEN · '+filter.toUpperCase()+'\\n\\n'+all.slice(-30).reverse().map(o=>'• '+o.orderNumber+' · '+money(o.total)+' · '+o.paymentStatus+(o.transactionId?' · TXID ✓':' · TXID —')+'\\n  '+o.customer.name+' · '+o.createdAt).join('\\n');
}
function adminTxidsText(){
 const all=[...orders.values()].filter(o=>o.transactionId);
 if(!all.length)return '🔗 Keine TXIDs zur Prüfung vorhanden.';
 return '🔗 TXID / ZAHLUNGSPRÜFUNG\\n\\n'+all.slice(-30).reverse().map(o=>'• '+o.orderNumber+' · '+o.transactionId+'\\n  '+money(o.total)+' · '+o.paymentStatus).join('\\n');
}
async function update(update){
  if(update.callback_query){
    const q=update.callback_query,id=String(q.message?.chat?.id||''),d=String(q.data||'');
    await api('answerCallbackQuery',{callback_query_id:q.id});
    if(d.startsWith('admin:')){
      if(!isAdmin(id,update.callback_query?.from?.username))return send(id,'⛔ Nicht autorisiert.');
      const a=d.slice(6);
      if(a==='stats')return send(id,adminStatsText(),{reply_markup:adminPanelKeyboard()});
      if(a==='views')return send(id,'👁 WEBSEITEN-AUFRUFE\\n\\nAktuelle Aufrufe seit dem letzten Serverstart: '+webshopViews,{reply_markup:adminPanelKeyboard()});
      if(a==='all')return send(id,adminOrdersText('all'),{reply_markup:adminPanelKeyboard()});
      if(a==='paid')return send(id,adminOrdersText('paid'),{reply_markup:adminPanelKeyboard()});
      if(a==='unpaid')return send(id,adminOrdersText('unpaid'),{reply_markup:adminPanelKeyboard()});
      if(a==='txids')return send(id,adminTxidsText(),{reply_markup:adminPanelKeyboard()});
    }
    if(d.startsWith('products:'))return send(id,'🧴 ATG PARFUMS · 332 DÜFTE\n\nTippe auf einen Duft, um ihn in den Warenkorb zu legen.',{reply_markup:productKeyboard(Number(d.slice(9)))});
    if(d==='home')return send(id,'👋 HERZLICH WILLKOMMEN BEI ATG PARFUMS!\n\nEntdecke unsere Duftauswahl und starte deinen Einkauf direkt hier im Telegram-Bot.\n\n🧴 332 Parfums entdecken\n🛒 Produkte in den Warenkorb legen\n🧾 Bestellung & Rechnung verwalten\n💳 Zahlungs-Wallets und QR-Codes\n🔗 TX-ID zur Zahlungsprüfung senden\n\n👇 Tippe auf „🚀 START / HAUPTMENÜ“, um loszulegen.',{reply_markup:mainKeyboardFor(id)});
    if(d.startsWith('add:')||d.startsWith('inc:')||d.startsWith('dec:')||d.startsWith('del:')){
      const op=d.split(':')[0],pid=d.split(':')[1],s=sess(id),p=catalog[pid];if(!p)return;
      const q0=Number(s.cart[pid]||0);
      if(op==='add'||op==='inc')s.cart[pid]=q0+1;
      if(op==='dec')s.cart[pid]=Math.max(0,q0-1);
      if(op==='del')delete s.cart[pid];
      const qty=Number(s.cart[pid]||0);
      await send(id,(op==='del'?'🗑️ Entfernt: ':'✓ Hinzugefügt: ')+(p.name||'ATG Parfum '+pid)+(qty?' · '+qty+' Stück':'')+'\n\n'+cartText(id),{reply_markup:cartKeyboard(id)});
      return;
    }
    if(d==='checkout')return checkoutStart(id);
    if(d==='cart')return send(id,cartText(id),{reply_markup:cartKeyboard(id)});
    if(d==='clearcart'){sess(id).cart={};return send(id,'🧹 Warenkorb geleert.',{reply_markup:mainKeyboardFor(id)})}
    if(d==='wallets')return walletsSend(id);
    if(d.startsWith('invoice:')){const o=get(d.slice(8));return o&&send(id,invoiceText(o),{reply_markup:orderKeyboard(o)})}
    if(d.startsWith('wallets:')){const o=get(d.slice(8));return o&&walletsSend(id,o)}
    if(d.startsWith('txid:')){
      const o=get(d.slice(5));if(!o)return;sess(id).pendingTx=o.orderNumber;
      return send(id,'🔗 TRANSAKTIONS-ID / TXID\n\nBestellung: '+o.orderNumber+'\nBetrag: '+money(o.total)+'\n\nBitte jetzt die vollständige TXID senden.',{reply_markup:{force_reply:true,input_field_placeholder:'TXID'}});
    }
    if(d.startsWith('paid:')){
      const o=get(d.slice(5));if(!o)return;
      if(!isAdmin(id,q.from?.username))return send(id,'⛔ Nicht autorisiert.');
      if(!o.transactionId)return send(id,'⛔ Erst TXID anfordern und prüfen.');
      o.paymentStatus='BEZAHLT';o.paidAt=new Date().toLocaleString('de-DE',{timeZone:'Europe/Berlin'});
      const invoice=invoiceText(o);
      await send(id,'💰 ZAHLUNG BESTÄTIGT\n\n'+invoice);
      if(o.telegramChatId&&o.telegramChatId!==id)await send(o.telegramChatId,'✅ ZAHLUNG BESTÄTIGT\n\n'+invoice,{reply_markup:{inline_keyboard:[[cb('🧾 Rechnung','invoice:'+o.orderNumber)]]}});
      if(supportChatId&&supportChatId!==id)await send(supportChatId,'🧾 ATG PARFUMS · RECHNUNG\n\n'+invoice);
      for(const adminId of adminChatIds)if(adminId!==id)await send(adminId,'🧾 ATG PARFUMS · RECHNUNG\n\n'+invoice);
      return;
    }
    return;
  }
  if(update.message){
    const m=update.message,id=String(m.chat?.id||''),t=String(m.text||'').trim();if(!id)return;
    const senderUsername=String(m.from?.username||'').replace(/^@/,'').toLowerCase();
    if(senderUsername && adminUsernames.has(senderUsername)) adminChatIds.add(id);
    if(t.startsWith('/start')){
      const orderNo=t.split(/\s+/)[1],o=orderNo?get(orderNo):null;
      if(o){o.telegramChatId=id;sess(id).lastOrder=o.orderNumber;await send(id,'🛒 BESTELLUNG / BESTELLINFORMATION\\n\\n'+orderText(o),{reply_markup:orderKeyboard(o)});await send(id,invoiceText(o),{reply_markup:orderKeyboard(o)});if(o.paymentStatus!=='BEZAHLT'){await walletsSend(id,o);sess(id).pendingTx=o.orderNumber;await send(id,'🔗 TX-ID EINGABE\\n\\nBestellung: '+o.orderNumber+'\\nBetrag: '+money(o.total)+'\\n\\nBitte sende jetzt die vollständige TX-ID deiner Zahlung.',{reply_markup:{force_reply:true,input_field_placeholder:'TX-ID eingeben'}});}return}
      return send(id,'👋 HERZLICH WILLKOMMEN BEI ATG PARFUMS!\n\nEntdecke unsere Duftauswahl und starte deinen Einkauf direkt hier im Telegram-Bot.\n\n🧴 332 Parfums entdecken\n🛒 Produkte in den Warenkorb legen\n🧾 Bestellung & Rechnung verwalten\n💳 Zahlungs-Wallets und QR-Codes\n🔗 TX-ID zur Zahlungsprüfung senden\n\n👇 Tippe auf „🚀 START / HAUPTMENÜ“, um loszulegen.',{reply_markup:mainKeyboardFor(id)});
    }
    if(t==='/shop')return send(id,'🛒 ATG PARFUMS',{reply_markup:mainKeyboardFor(id)});
    if(t==='/wallets')return walletsSend(id);
    if(t==='/admin'){if(!isAdmin(id,m.from?.username))return send(id,'⛔ Nicht autorisiert.');return send(id,adminStatsText(),{reply_markup:adminPanelKeyboard()})}
    if(t==='/orders'){const o=sess(id).lastOrder?get(sess(id).lastOrder):null;return send(id,o?invoiceText(o):'📋 Keine Bestellung gefunden.',{reply_markup:o?orderKeyboard(o):mainKeyboard()})}
    if(t==='/products')return send(id,'🧴 ATG PARFUMS · 332 DÜFTE\n\nTippe auf einen Duft, um ihn in den Warenkorb zu legen.',{reply_markup:productKeyboard(0)});
    const s=sess(id);
    if(s.checkoutStep){
      if(s.checkoutStep==='name'){s.checkout.name=t;s.checkoutStep='email';return send(id,'📧 Danke. Bitte gib jetzt deine E-Mail-Adresse ein:',{reply_markup:{force_reply:true,input_field_placeholder:'E-Mail'}})}
      if(s.checkoutStep==='email'){if(!/^\S+@\S+\.\S+$/.test(t))return send(id,'❌ Bitte gib eine gültige E-Mail-Adresse ein.');s.checkout.email=t;s.checkoutStep='address';return send(id,'📍 Bitte gib jetzt deine vollständige Lieferadresse ein:',{reply_markup:{force_reply:true,input_field_placeholder:'Straße, Hausnummer, PLZ, Ort'}})}
      if(s.checkoutStep==='address'){s.checkout.address=t;return createBotOrder(id)}
    }
    if(s.pendingTx){
      const o=get(s.pendingTx);if(o){o.transactionId=t;o.telegramChatId=id;s.pendingTx=null;
        for(const adminId of adminChatIds)await send(adminId,'🔗 TXID EINGEGANGEN\n\n'+orderText(o),{reply_markup:{inline_keyboard:[[cb('✅ Zahlung bestätigen','paid:'+o.orderNumber)]]}});
        if(supportChatId&&!adminChatIds.has(supportChatId))await send(supportChatId,'🔗 TXID EINGEGANGEN\n\n'+orderText(o),{reply_markup:{inline_keyboard:[[cb('✅ Zahlung bestätigen','paid:'+o.orderNumber)]]}});
        return send(id,'✅ TXID gespeichert und zur Prüfung weitergeleitet.',{reply_markup:orderKeyboard(o)});
      }
    }
  }
}
async function configure(base=publicBaseUrl){if(!token)return {enabled:false};const me=await api('getMe');if(!me.ok)return {enabled:true,authenticated:false,error:me.description};await loadCatalog();const hook=await api('setWebhook',{url:base+'/api/telegram-webhook',...(webhookSecret?{secret_token:webhookSecret}:{})});await api('setMyCommands',{commands:[{command:'start',description:'ATG Parfums starten'},{command:'products',description:'332 Parfums anzeigen'},{command:'cart',description:'Warenkorb anzeigen'},{command:'orders',description:'Bestellung/Rechnung'},{command:'wallets',description:'Zahlungs-Wallets'}]});return {enabled:true,authenticated:true,username:me.result?.username,webhook:hook,catalogCount:Object.keys(catalog).length}}
function diagnostics(){return {tokenConfigured:Boolean(token),botUsername,webhookUrl:publicBaseUrl+'/api/telegram-webhook',adminRecipients:adminChatIds.size,supportConfigured:Boolean(supportChatId),wallets:{BTC:Boolean(wallets.BTC),SOL:Boolean(wallets.SOL),BNB:Boolean(wallets.BNB)},catalogCount:Object.keys(catalog).length}}
function recordView(){webshopViews++;return webshopViews} module.exports={handleUpdate:update,configure,sendOrder,diagnostics,recordView,webhookSecret,botUsername};