// Offline tests: no Google credentials, email delivery or external HTTP requests.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '../src/Code.gs'), 'utf8');
function harness(initial = {}) {
  const properties = new Map(Object.entries(initial));
  const sent = [];
  const logs = [];
  const context = vm.createContext({
    console: { log: x => logs.push(x) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => properties.get(k) ?? null }) },
    MailApp: { sendEmail: mail => sent.push(mail) },
    Utilities: { formatDate: (date, tz, pattern) => {
      // Only patterns required by the template tests; deterministic UTC fixture formatting.
      const d = new Date(date);
      const options = pattern === 'h:mm a'
        ? {hour:'numeric',minute:'2-digit',hour12:true,timeZone:tz}
        : {weekday:'long',day:'numeric',month:'short',timeZone:tz};
      return new Intl.DateTimeFormat('en-GB', options).format(d).replace(/\b(am|pm)\b/g, m=>m.toUpperCase());
    } }
  });
  vm.runInContext(source, context);
  return { run: code => vm.runInContext(code, context), sent, logs };
}
const n = 'Date.UTC(2025,0,15,12)';
const forecast = `(min,delay=8,current=6)=>({min,current,points:[{time:${n}+delay*HOUR,temp:min}]})`;
const cases = [
 ['warning at 3°C', `decide_({}, f(3),12,${n}).type`, 'WARNING'],
 ['suppress repeated warning', `decide_({active:true,alertMin:3},f(2.5),13,${n}).type`, 'NONE'],
 ['escalate at freezing', `decide_({active:true,alertMin:2.5},f(0),14,${n}).type`, 'ESCALATION'],
 ['escalate by two degrees', `decide_({active:true,alertMin:0},f(-2),15,${n}).type`, 'ESCALATION'],
 ['first warm check', `decide_({active:true,alertMin:-2},f(4.5),16,${n}).type`, 'NONE'],
 ['second warm check clears', `decide_({active:true,alertMin:-2,clearCount:1},f(4.5),17,${n}).type`, 'CLEAR'],
 ['morning deferral', `decide_({},f(3,8),8,${n}).type`, 'NONE'],
 ['urgent morning warning', `decide_({},f(3,4),8,${n}).type`, 'WARNING'],
 ['above warning threshold', `decide_({},f(3.1),12,${n}).type`, 'NONE'],
 ['cold current resets clear counter', `decide_({active:true,alertMin:2,clearCount:1},f(4.1,8,3),12,${n}).state.clearCount`, 0],
 ['escalate crossing -5°C', `decide_({active:true,alertMin:-4.5},f(-5),15,${n}).type`, 'ESCALATION'],
 ['4°C exactly does not clear', `decide_({active:true,alertMin:0,clearCount:1},f(4),16,${n}).type`, 'NONE']
];
for (const [name, expression, expected] of cases) test(name, () => {
  const h = harness();
  assert.equal(h.run(`{const f=${forecast}; ${expression}}`), expected);
});
test('original built-in ten-assertion suite', () => { const h=harness(); h.run('testAlertLogic()'); assert.match(h.logs[0],/All 10/); });
test('missing recipients fails without sending', () => { const h=harness(); assert.throws(()=>h.run('sendSampleEmail()'),/ADMIN_EMAIL/); assert.equal(h.sent.length,0); });
test('missing coordinates fail closed', () => { const h=harness(); assert.throws(()=>h.run('CFG.LAT'),/LATITUDE/); });
test('out-of-range coordinates rejected', () => { const h=harness({LATITUDE:'91'}); assert.throws(()=>h.run('CFG.LAT'),/LATITUDE/); });
// Reserved .invalid domains; these addresses are never sent to a network.
const demo = {ADMIN_EMAIL:'admin@example.invalid', WEATHER_RECIPIENTS:'reader@example.invalid, admin@example.invalid', TIME_ZONE:'UTC'};
test('sample email is administrator-only and clearly labelled', () => { const h=harness(demo); h.run('sendSampleEmail()'); assert.equal(h.sent[0].to,demo.ADMIN_EMAIL); assert.match(h.sent[0].subject,/^\[TEST\]/); assert.match(h.sent[0].body,/No action needed/); assert.ok(!h.sent[0].htmlBody.includes('<img')); });
test('test delivery goes to all configured readers', () => { const h=harness(demo); h.run('testDeliveryToRecipients()'); assert.equal(h.sent[0].to,'reader@example.invalid,admin@example.invalid'); });
test('live weather alerts use weather distribution list', () => { const h=harness(demo); h.run("sendWeather_('WARNING',sample_(false),false)"); assert.equal(h.sent[0].to,'reader@example.invalid,admin@example.invalid'); assert.ok(!h.sent[0].subject.startsWith('[TEST]')); });
test('clear and escalation messages use distinct wording', () => { const h=harness(demo); h.run('sendSampleAllClear();sendSampleEscalation()'); assert.match(h.sent[0].body,/thawed/); assert.match(h.sent[1].subject,/Colder weather expected/); });
test('forecast parser accepts complete synthetic series', () => { const h=harness(); assert.equal(h.run(`{const now=new Date(${n});const times=Array.from({length:25},(_,i)=>(${n}+i*HOUR)/1000);parseForecast_({current:{time:${n}/1000,temperature_2m:8},hourly:{time:times,temperature_2m:times.map((_,i)=>i===10?-2:8)}},now).min}`),-2); });
test('forecast parser rejects stale current observation', () => { const h=harness(); assert.throws(()=>h.run(`parseForecast_({current:{time:${n}/1000-7200,temperature_2m:8},hourly:{time:[],temperature_2m:[]}},new Date(${n}))`),/stale/); });
test('forecast parser rejects missing hourly data', () => { const h=harness(); assert.throws(()=>h.run(`parseForecast_({current:{time:${n}/1000,temperature_2m:8},hourly:{time:[],temperature_2m:[]}},new Date(${n}))`),/Missing hourly/); });
