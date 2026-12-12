/** Garden Frost Alert v1.2 — public demo — Google Apps Script (V8). */
const CFG = Object.freeze({
  get RECIPIENTS() { return recipients_('WEATHER_RECIPIENTS'); },
  get ADMIN() { return recipients_('ADMIN_EMAIL', true); },
  get LAT() { return coordinate_('LATITUDE', 90); },
  get LON() { return coordinate_('LONGITUDE', 180); },
  get TZ() { return P().getProperty('TIME_ZONE') || 'Europe/London'; },
  WARN: 3, CLEAR: 4, FIRST_HOUR: 12, URGENT_HOURS: 6,
  ESCALATION_DROP: 2, CLEAR_CHECKS: 2, REPORT_HOUR: 9, MAX_LOCATION_KM: 10
});
const P = () => PropertiesService.getScriptProperties();
const HOUR = 3600000;

// Public demo: configure private values in Apps Script > Project Settings > Script properties.
function recipients_(key, single = false) {
  const raw = P().getProperty(key) || '';
  const items = raw.split(',').map(x => x.trim()).filter(Boolean);
  if (!items.length || (single && items.length !== 1) || items.some(x => !/^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/.test(x))) {
    throw new Error('Set a valid ' + key + ' script property.');
  }
  return [...new Set(items)].join(',');
}
function coordinate_(key, limit) {
  const raw = P().getProperty(key);
  const value = Number(raw);
  if (raw === null || !raw.trim() || !Number.isFinite(value) || Math.abs(value) > limit) {
    throw new Error('Set a valid ' + key + ' script property.');
  }
  return value;
}
function validateConfiguration_() {
  const recipients = CFG.RECIPIENTS.split(',').length;
  CFG.ADMIN; CFG.LAT; CFG.LON;
  if (!(P().getProperty('WEATHERAPI_KEY') || '').trim()) throw new Error('Set WEATHERAPI_KEY script property.');
  // Validate the configured timezone without a network call.
  Utilities.formatDate(new Date(), CFG.TZ, 'yyyy-MM-dd');
  return recipients;
}
const HEADERS = ['Timestamp', 'Status', 'Current °C', 'Next 24h minimum °C', 'Coldest time', 'Notification', 'Details'];

// STEP 1: run once; creates a private spreadsheet, but no trigger or email.
function setupProject() {
  const lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    if (!P().getProperty('LOG_ID')) {
      const ss = SpreadsheetApp.create('Garden Frost Alert – Activity Log');
      ss.setSpreadsheetTimeZone(CFG.TZ);
      const sh = ss.getSheets()[0]; sh.setName('Activity');
      sh.appendRow(HEADERS); sh.setFrozenRows(1);
      sh.getRange(1,1,1,HEADERS.length).setBackground('#173b53').setFontColor('#ffffff').setFontWeight('bold');
      sh.getRange('A2:A').setNumberFormat('dd mmm yyyy hh:mm');
      sh.getRange('C2:D').setNumberFormat('0.0');
      sh.setColumnWidth(1,165); sh.setColumnWidth(5,180); sh.setColumnWidth(7,440);
      P().setProperty('LOG_ID',ss.getId());
      P().setProperty('ENABLED','false');
    }
    console.log('Activity log: ' + logUrl_());
    console.log('Live alerts: ' + (P().getProperty('ENABLED') === 'true' ? 'enabled' : 'disabled'));
  } finally { lock.releaseLock(); }
}

// STEP 2: fetch live forecast and record a test check. No email.
function testWeatherConnection() {
  const now = new Date(); const f = fetchForecast_(now);
  log_('TEST',f,'NONE','Live API connectivity test; no alert sent.');
  console.log(JSON.stringify({provider:f.provider, matchedLocation:f.matchedLocation, distanceKm:f.distanceKm, current:f.current, minimum:f.min, coldest:fmt_(f.coldest,'EEE d MMM HH:mm'), hours:f.points.length}));
}

// STEP 3: send only the administrator an example of the proposed email. No live state changes.
function sendSampleEmail() { sendWeather_('WARNING',sample_(false),true); }
function sendSampleEscalation() { sendWeather_('ESCALATION',sample_(false),true); }
function sendSampleAllClear() { sendWeather_('CLEAR',sample_(true),true); }
function sendSampleHealthReport() { sendHealth_(new Date(),true); }

// STEP 4: run only after approval. Creates a single hourly trigger.
function activateSystem() {
  const lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    if (!P().getProperty('LOG_ID')) throw new Error('Run setupProject first.');
    if (P().getProperty('ENABLED') === 'true' && ScriptApp.getProjectTriggers().some(t=>t.getHandlerFunction()==='hourlyCheck')) {
      console.log('Already active.'); return;
    }
    // Preflight access without sending a weather email.
    validateConfiguration_();
    fetchForecast_(new Date()); sheet_().getLastRow();
    if (MailApp.getRemainingDailyQuota() < CFG.RECIPIENTS.split(',').length + 1) throw new Error('Insufficient email quota.');
    removeTriggers_();
    ScriptApp.newTrigger('hourlyCheck').timeBased().everyHours(1).create();
    P().setProperty('ENABLED','true');
    console.log('LIVE: first hourly run may send a frost warning to weather recipients.');
  } finally { lock.releaseLock(); }
}
function deactivateSystem() {
  const lock = LockService.getScriptLock(); lock.waitLock(30000);
  try { P().setProperty('ENABLED','false'); removeTriggers_(); console.log('System disabled.'); }
  finally { lock.releaseLock(); }
}
function removeTriggers_() {
  ScriptApp.getProjectTriggers().filter(t=>t.getHandlerFunction()==='hourlyCheck').forEach(t=>ScriptApp.deleteTrigger(t));
}

// Scheduled entry point. Disabled unless explicitly activated.
function hourlyCheck() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return;
  try {
    if (P().getProperty('ENABLED') !== 'true') { console.log('Disabled.'); return; }
    const now = new Date();
    let f = null;
    try {
      f = fetchForecast_(now);
      // Verify logging is available before attempting notifications.
      sheet_().getLastRow();
      const old = JSON.parse(P().getProperty('FROST_STATE') || '{}');
      const action = decide_(old,f,Number(fmt_(now,'H')),now.getTime());
      if (action.type !== 'NONE') sendWeather_(action.type,f,false);
      P().setProperty('FROST_STATE',JSON.stringify(action.state));
      P().setProperty('LAST_SUCCESS',now.toISOString());
      log_('OK',f,action.type,action.reason);
      if (P().getProperty('FAILURE_ACTIVE') === 'true') {
        adminMail_('Recovered','The frost alert system has completed a successful check again.\nActivity log: '+logUrl_());
        P().deleteProperty('FAILURE_ACTIVE'); P().deleteProperty('LAST_FAILURE_EMAIL');
      }
      // Monday at the first successful check on or after 09:00 UK time.
      const day = fmt_(now,'yyyy-MM-dd');
      if (fmt_(now,'EEE') === 'Mon' && Number(fmt_(now,'H')) >= CFG.REPORT_HOUR && P().getProperty('LAST_REPORT') !== day) {
        sendHealth_(now,false); P().setProperty('LAST_REPORT',day);
      }
    } catch (e) {
      // Failed checks must not count towards all-clear confirmation.
      const state = JSON.parse(P().getProperty('FROST_STATE') || '{}');
      state.clearCount = 0; P().setProperty('FROST_STATE',JSON.stringify(state));
      try { log_('ERROR',f,'NONE',String(e).slice(0,500)); } catch (ignored) { console.error(ignored); }
      P().setProperty('FAILURE_ACTIVE','true');
      const last = Number(P().getProperty('LAST_FAILURE_EMAIL') || 0);
      if (now.getTime()-last >= 24*HOUR) {
        adminMail_('System failure','A scheduled check failed. The system will retry at the next hourly run.\n\n'+String(e)+'\n\nActivity log: '+logUrl_());
        P().setProperty('LAST_FAILURE_EMAIL',String(now.getTime()));
      }
      throw e; // also visible in Apps Script Executions
    }
  } finally { lock.releaseLock(); }
}

// Pure decision logic: one warning per cold spell, escalation at freezing or >=2°C colder.
function decide_(previous,f,localHour,nowMs) {
  const s = Object.assign({active:false,alertMin:null,clearCount:0},previous);
  const risk = f.min <= CFG.WARN;
  const imminent = f.points.some(p=>p.temp<=CFG.WARN && p.time-nowMs<=CFG.URGENT_HOURS*HOUR);
  let type='NONE', reason='No new notification needed.';
  if (!s.active) {
    s.clearCount=0;
    if (risk && (localHour>=CFG.FIRST_HOUR || imminent)) {
      type='WARNING'; s.active=true; s.alertMin=f.min; reason='New frost risk.';
    } else if (risk) { reason='Risk detected; waiting until midday unless imminent.'; }
  } else if (risk) {
    s.clearCount=0;
    if ((s.alertMin>0 && f.min<=0) || (s.alertMin>-5 && f.min<=-5) || f.min<=s.alertMin-CFG.ESCALATION_DROP) {
      type='ESCALATION'; s.alertMin=f.min; reason='Forecast has worsened significantly.';
    }
  } else if (f.current>CFG.CLEAR && f.min>CFG.CLEAR) {
    s.clearCount++;
    if (s.clearCount>=CFG.CLEAR_CHECKS) {
      type='CLEAR'; s.active=false; s.alertMin=null; s.clearCount=0; reason='Two consecutive checks above recovery threshold.';
    } else { reason='First warmer check; awaiting confirmation.'; }
  } else { s.clearCount=0; reason='Still close to frost threshold; protection remains advised.'; }
  return {type,state:s,reason};
}

// Try the primary and then the backup once per check. Never log a request URL or API key.
function fetchForecast_(now) {
  return selectForecast_(now, fetchWeatherAPI_, fetchOpenMeteo_);
}
function selectForecast_(now, primary, backup) {
  let firstError;
  try { return primary(now); }
  catch (e) { firstError = safeProviderError_(e); }
  try {
    const f = backup(now);
    f.fallback = true;
    f.primaryError = firstError;
    return f;
  } catch (e) {
    throw new Error('Both forecast providers failed: WeatherAPI: '+firstError+'; Open-Meteo: '+safeProviderError_(e));
  }
}
function providerError_(message) {
  const e = new Error(message); e.safeProviderMessage = message; return e;
}
function safeProviderError_(e) {
  return e && e.safeProviderMessage ? e.safeProviderMessage : 'Forecast request or validation failed';
}
function fetchJson_(url) {
  let response;
  try { response = UrlFetchApp.fetch(url, {muteHttpExceptions:true}); }
  catch (e) { throw providerError_('Connection failed'); }
  const status = response.getResponseCode();
  if (status !== 200) throw providerError_('HTTP '+status);
  try { return JSON.parse(response.getContentText()); }
  catch (e) { throw providerError_('Invalid JSON'); }
}
function locationDistanceKm_(lat, lon) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat)>90 || Math.abs(lon)>180) throw providerError_('Missing or invalid matched coordinates');
  const rad = x => x*Math.PI/180;
  const a = Math.sin(rad(lat-CFG.LAT)/2)**2 + Math.cos(rad(CFG.LAT))*Math.cos(rad(lat))*Math.sin(rad(lon-CFG.LON)/2)**2;
  return 6371*2*Math.asin(Math.sqrt(Math.min(1,a)));
}
function validateLocation_(lat,lon) {
  const km=locationDistanceKm_(lat,lon);
  if (km>CFG.MAX_LOCATION_KM) throw providerError_('Matched location too far away ('+km.toFixed(1)+' km)');
  return km;
}
function normalizeWeatherAPI_(data,now) {
  if (!data || !data.location || !data.current || !data.forecast || !Array.isArray(data.forecast.forecastday)) throw providerError_('Incomplete WeatherAPI response');
  const km=validateLocation_(data.location.lat,data.location.lon);
  if(data.location.tz_id!==CFG.TZ) throw providerError_('Unexpected matched time zone');
  const hours=data.forecast.forecastday.flatMap(d=>Array.isArray(d.hour)?d.hour:[]);
  const f=validateProviderForecast_({current:{temperature_2m:data.current.temp_c,time:data.current.last_updated_epoch},hourly:{time:hours.map(h=>h.time_epoch),temperature_2m:hours.map(h=>h.temp_c)}},now);
  return Object.assign(f,{provider:'WeatherAPI.com',matchedLocation:String(data.location.name||'Unknown'),matchedLat:data.location.lat,matchedLon:data.location.lon,distanceKm:km,currentUpdated:new Date(data.current.last_updated_epoch*1000)});
}
function validateProviderForecast_(data,now) {
  try { return parseForecast_(data,now); }
  catch(e) { throw providerError_('Incomplete, invalid or stale forecast'); }
}
function fetchWeatherAPI_(now) {
  const key=P().getProperty('WEATHERAPI_KEY');
  if(!key) throw providerError_('WEATHERAPI_KEY missing');
  const url='https://api.weatherapi.com/v1/forecast.json?key='+encodeURIComponent(key)+'&q='+CFG.LAT+','+CFG.LON+'&days=3&aqi=no&alerts=no';
  return normalizeWeatherAPI_(fetchJson_(url),now);
}
function fetchOpenMeteo_(now) {
  const url='https://api.open-meteo.com/v1/forecast?latitude='+CFG.LAT+'&longitude='+CFG.LON+'&current=temperature_2m&hourly=temperature_2m&forecast_days=3&timezone=GMT&timeformat=unixtime&temperature_unit=celsius&cell_selection=land';
  const data=fetchJson_(url);
  const km=validateLocation_(data.latitude,data.longitude);
  const f=validateProviderForecast_(data,now);
  return Object.assign(f,{provider:'Open-Meteo',matchedLocation:'Forecast grid cell',matchedLat:data.latitude,matchedLon:data.longitude,distanceKm:km,currentUpdated:new Date(data.current.time*1000)});
}
// No emails, log writes or alert state changes. Test the primary alone.
function testWeatherAPIConnection() {
  const f=fetchWeatherAPI_(new Date());
  console.log('Provider: '+f.provider+'; matched location: '+f.matchedLocation);
  console.log('Requested coordinates: '+CFG.LAT+', '+CFG.LON);
  console.log('Matched coordinates: '+f.matchedLat+', '+f.matchedLon+'; distance: '+f.distanceKm.toFixed(2)+' km');
  console.log('Current temperature: '+deg_(f.current)+'; data updated: '+fmt_(f.currentUpdated,'EEE d MMM HH:mm'));
  console.log('Next 24h minimum: '+deg_(f.min)+'; coldest time: '+fmt_(f.coldest,'EEE d MMM HH:mm')+'; readings: '+f.points.length);
  console.log('SUCCESS: primary connection, location and forecast checks passed.');
}
// Pure simulated provider-switching tests. No network calls or email.
function testProviderSwitching() {
  const now=new Date(); let backupCalls=0;
  const primary=()=>({provider:'WeatherAPI.com'});
  const backup=()=>{backupCalls++; return {provider:'Open-Meteo'};};
  const fail=()=>{throw providerError_('HTTP 429');};
  function check(ok,label){if(!ok) throw new Error('Test failed: '+label);}
  check(selectForecast_(now,primary,backup).provider==='WeatherAPI.com'&&backupCalls===0,'primary success');
  const f=selectForecast_(now,fail,backup);
  check(f.provider==='Open-Meteo'&&f.fallback&&f.primaryError==='HTTP 429'&&backupCalls===1,'429 fallback');
  let err; try {selectForecast_(now,fail,fail);}catch(e){err=e;}
  check(err&&err.message.includes('Both forecast providers failed'),'both fail');
  check(validateLocation_(CFG.LAT,CFG.LON)===0,'correct location');
  let distant; try{validateLocation_(CFG.LAT+1,CFG.LON);}catch(e){distant=e;}
  check(distant&&distant.message.includes('too far'),'distant location rejected');
  check(safeProviderError_(new Error('private URL'))==='Forecast request or validation failed','secret-safe error');
  console.log('All 6 provider switching and location tests passed. No network or email used.');
}
function parseForecast_(data,now) {
  const n=now.getTime(), c=data.current, h=data.hourly;
  if (!c || !h || !Array.isArray(h.time) || !Array.isArray(h.temperature_2m) || h.time.length!==h.temperature_2m.length || !Number.isFinite(c.temperature_2m) || !Number.isFinite(c.time) || (n-c.time*1000>90*60000 || c.time*1000-n>5*60000)) throw new Error('Incomplete or stale forecast.');
  const points=[{time:c.time*1000,temp:c.temperature_2m}];
  const expectedFirst=Math.ceil(n/HOUR)*HOUR;
  const hours=new Map();
  h.time.forEach((t,i)=>{ if(Number.isFinite(t)) hours.set(t*1000,h.temperature_2m[i]); });
  for(let t=expectedFirst;t<=n+24*HOUR;t+=HOUR) {
    const temp=hours.get(t);
    if(!Number.isFinite(temp)) throw new Error('Missing hourly temperature at '+new Date(t).toISOString());
    if(t>points[0].time) points.push({time:t,temp});
  }
  return summarize_(points,c.temperature_2m,now);
}
function summarize_(points,current,now) {
  const cold=points.reduce((a,b)=>a.temp<=b.temp?a:b);
  return {points,current,min:cold.temp,coldest:new Date(cold.time),checked:now};
}
function sample_(warm) {
  const now=new Date(), start=Math.floor(now.getTime()/HOUR)*HOUR;
  const vals=warm?[7,7,6,6,5.5,5,5,5.5,6,7,8,8,7]:[6,5,4,2,1,0,-0.5,-1.4,-1,0,2,4,5];
  return summarize_(vals.map((temp,i)=>({time:start+i*2*HOUR,temp})),vals[0],now);
}
function fmt_(d,pattern) { return Utilities.formatDate(new Date(d),CFG.TZ,pattern); }
function deg_(n) { return Number(n).toFixed(1)+'°C'; }
function esc_(s) { return String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }

// Short weather emails. Forecast checks remain recorded in the activity log.
function sendWeather_(type,f,test,testRecipient) {
  const isClear=type==='CLEAR', isEsc=type==='ESCALATION';
  const headline=isClear?'Frost risk has eased':isEsc?'Colder weather expected':f.min<=0?'Frost expected':'Possible frost';
  const clock=d=>fmt_(d,'h:mm a').replace('AM','am').replace('PM','pm').replace(':00 ',' ');
  const when=d=>fmt_(d,'EEEE d MMM')+' at '+clock(d);
  const firstCold=f.points.find(p=>p.temp<=CFG.WARN);
  const immediate=!firstCold || firstCold.time<=f.checked.getTime()+HOUR;
  const deadline=immediate?'as soon as possible':'before '+when(firstCold.time);
  const action=isClear?'You can remove protective covers once your plants and soil have thawed.':isEsc?'The forecast is colder than before. Please make sure vulnerable outdoor plants are protected.':'Please cover vulnerable outdoor plants '+deadline+'.';
  const follow=isClear?'Frost is not expected in the next 24 hours.':isEsc?'':'Another email will let you know when the frost risk has eased.';
  const note=test?'TEST EMAIL – example only. No action needed.':'';
  const banner=test?'<div style="padding:12px;background:#fff2cf;color:#76580f;font-weight:bold;margin-bottom:16px">'+note+'</div>':'';
  const sourceName=f.provider==='Open-Meteo'?'Open-Meteo':f.provider==='WeatherAPI.com'?'WeatherAPI.com':'Example data';
  const sourceUrl=f.provider==='Open-Meteo'?'https://open-meteo.com/':f.provider==='WeatherAPI.com'?'https://www.weatherapi.com/':'';
  const sourceHtml=sourceUrl?'<a href="'+sourceUrl+'">'+sourceName+'</a>':sourceName;
  const temperature=isClear?'':'<div style="background:#f2f7fa;border:1px solid #dce5eb;padding:16px;margin:20px 0"><div style="font-size:15px">Lowest expected temperature</div><div style="font-size:34px;font-weight:bold;color:#287aa7;margin:5px 0">'+deg_(f.min)+'</div><div style="font-size:16px">'+esc_(when(f.coldest))+'</div></div>';
  const html='<div style="background:#eef3f6;padding:12px;font-family:Arial,sans-serif;color:#203849"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;margin:auto;background:#fff;border:1px solid #dce5eb"><tr><td style="background:#173b53;color:#fff;padding:20px"><div style="font-size:25px;font-weight:bold">Garden Frost Alert</div><div style="font-size:14px;color:#dceaf5;margin-top:5px">Your garden weather service</div></td></tr><tr><td style="padding:22px;font-size:18px;line-height:1.5">'+banner+'<h1 style="font-size:24px;line-height:1.2;margin:0 0 18px;color:'+(isClear?'#267650':'#a34d30')+'">'+headline+'</h1><p>Hello,</p>'+(isClear?'<p>'+follow+'</p>':'')+'<p style="font-weight:bold">'+esc_(action)+'</p>'+temperature+(!isClear&&follow?'<p>'+follow+'</p>':'')+'</td></tr><tr><td style="padding:14px 22px;border-top:1px solid #dce5eb;font-size:12px;color:#657986">Automatic garden weather alert · your local area<br>Weather data: '+sourceHtml+'</td></tr></table></div>';
  const body=(test?note+'\n\n':'')+headline+'\n\nHello,\n\n'+(isClear?follow+'\n\n':'')+action+(isClear?'':'\n\nLowest expected temperature: '+deg_(f.min)+'\n'+when(f.coldest))+(!isClear&&follow?'\n\n'+follow:'')+'\n\nAutomatic garden weather alert · your local area\nWeather data: '+(sourceUrl||sourceName);
  MailApp.sendEmail({to:test?(testRecipient||CFG.ADMIN):CFG.RECIPIENTS,subject:(test?'[TEST] ':'')+'Garden Frost Alert | '+headline+(isClear?'':' ('+deg_(f.min)+')'),body,htmlBody:html,name:'Garden Frost Alert'});
  console.log((test?'TEST ':'LIVE ')+type+' sent.');
}
// Send the actual short HTML alert to weather recipients, explicitly labelled as a test.
function testDeliveryToRecipients() { sendWeather_('WARNING',sample_(false),true,CFG.RECIPIENTS); }
function sheet_() { const id=P().getProperty('LOG_ID'); if(!id) throw new Error('Run setupProject first.'); return SpreadsheetApp.openById(id).getSheetByName('Activity'); }
function logUrl_() { return 'https://docs.google.com/spreadsheets/d/'+P().getProperty('LOG_ID')+'/edit'; }
function log_(status,f,notification,details) {
  const source=f&&f.provider?'[Provider: '+f.provider+'] [Match: '+f.distanceKm.toFixed(2)+' km] [Current data updated: '+fmt_(f.currentUpdated,'EEE d MMM HH:mm')+'] '+(f.fallback?'[Fallback: '+f.primaryError+'] ':''):'';
  sheet_().appendRow([new Date(),status,f?f.current:'',f?f.min:'',f?fmt_(f.coldest,'EEE d MMM HH:mm'):'',notification,source+details]);
}
function adminMail_(subject,body) { MailApp.sendEmail({to:CFG.ADMIN,subject:'Garden Frost Alert | '+subject,body,name:'Garden Frost Alert'}); }
function sendHealth_(now,test) {
  const rows=sheet_().getDataRange().getValues().slice(1).filter(r=>r[0] instanceof Date && r[0].getTime()>=now.getTime()-7*24*HOUR && r[0].getTime()<=now.getTime() && r[1]!=='TEST');
  const ok=rows.filter(r=>r[1]==='OK'), errors=rows.filter(r=>r[1]==='ERROR');
  const nums=ok.map(r=>r[3]).filter(v=>typeof v==='number');
  const count=t=>rows.filter(r=>r[5]===t).length;
  const last=P().getProperty('LAST_SUCCESS');
  const status=P().getProperty('ENABLED')!=='true'?'DISABLED':P().getProperty('FAILURE_ACTIVE')==='true'?'DEGRADED':!last||now.getTime()-new Date(last).getTime()>2*HOUR?'CHECK REQUIRED':'OPERATIONAL';
  const lines=[['System status',status],['Successful checks',ok.length],['Failed checks',errors.length],['WeatherAPI checks',ok.filter(r=>String(r[6]).includes('[Provider: WeatherAPI.com]')).length],['Backup checks',ok.filter(r=>String(r[6]).includes('[Provider: Open-Meteo]')).length],['Frost warnings',count('WARNING')],['Escalations',count('ESCALATION')],['All-clear messages',count('CLEAR')],['Lowest forecast temperature',nums.length?deg_(Math.min(...nums)):'No live data'],['Last successful check',last?fmt_(last,'EEE d MMM yyyy HH:mm'):'None']];
  const body=lines.map(r=>r.join(': ')).join('\n')+'\n\nActivity log: '+logUrl_();
  const html='<div style="font-family:Arial,sans-serif;max-width:600px;color:#203849"><div style="background:#173b53;color:white;padding:22px"><h2 style="margin:0">Garden Frost Alert</h2><p>Weekly system health report</p></div><p>Previous seven days · '+esc_(fmt_(now,'d MMMM yyyy'))+'</p><table width="100%" cellspacing="0">'+lines.map(r=>'<tr><td style="padding:10px;border-bottom:1px solid #ddd">'+esc_(r[0])+'</td><td style="padding:10px;border-bottom:1px solid #ddd;text-align:right;font-weight:bold">'+esc_(r[1])+'</td></tr>').join('')+'</table><p><a href="'+logUrl_()+'">Open activity log</a></p></div>';
  MailApp.sendEmail({to:CFG.ADMIN,subject:(test?'[TEST] ':'')+'Garden Frost Alert | Weekly system health',body,htmlBody:html,name:'Garden Frost Alert'});
}

// Runs pure logic tests; no messages or external data access.
function testAlertLogic() {
  const n=Date.UTC(2025,0,15,12);
  function f(temp,delay=8,cur=6) {return {min:temp,current:cur,points:[{time:n+delay*HOUR,temp}]};}
  function eq(actual,expected,label) {if(actual!==expected) throw new Error(label+': expected '+expected+', got '+actual);}
  let a=decide_({},f(3),12,n); eq(a.type,'WARNING','Threshold');
  let b=decide_(a.state,f(2.5),13,n); eq(b.type,'NONE','Duplicate suppression');
  b=decide_(b.state,f(0),14,n); eq(b.type,'ESCALATION','Freezing escalation');
  b=decide_(b.state,f(-2),15,n); eq(b.type,'ESCALATION','2 degree escalation');
  b=decide_(b.state,f(4.5),16,n); eq(b.type,'NONE','First warm check');
  b=decide_(b.state,f(4.5),17,n); eq(b.type,'CLEAR','Second warm check');
  eq(decide_({},f(3,8),8,n).type,'NONE','Morning deferral');
  eq(decide_({},f(3,4),8,n).type,'WARNING','Urgent morning alert');
  eq(decide_({},f(3.1),12,n).type,'NONE','Above warning threshold');
  eq(decide_({active:true,alertMin:2,clearCount:1},f(4.1,8,3),12,n).state.clearCount,0,'Cold current temperature blocks clear');
  console.log('All 10 alert logic tests passed. No email sent.');
}
