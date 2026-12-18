// Offline synthetic simulation. No Firebase bootstrap, network, private records or credentials.
import assert from 'node:assert/strict'
import { addPayment, applyMeters } from '../src/domain/billing.js'
import { encodeChange, packHistory, previousUnit, unpackHistory } from '../src/domain/history.js'

const size = x => Buffer.byteLength(JSON.stringify(x))
const MiB = 1024**2
let unit = {name:'Apartment 14',floorName:'Ground',floorLevel:0,type:'Residence',
 contact:'',elecUnit:'E-111',waterConn:'W-111',garbageId:'',isPrivate:false,
 tenants:[{id:'t1',name:'Fictional resident',joinMonth:'2019-01',leaveMonth:null,phone:''}],
 rentCycles:[{startMonth:'2019-01',endMonth:null,amount:13000}],monthlyRecords:{}}
let raw = unit, oldBytes = 0, newBytes = 0
const timeline = [], versions = [], states = [unit]

async function save(key,bill) {
 const next={...unit,monthlyRecords:{...unit.monthlyRecords,[key]:bill}}
 const {current,before}=await encodeChange(raw,next)
 oldBytes+=size(await packHistory(unit))
 newBytes+=size(before)
 assert.deepEqual(await unpackHistory(current),next)
 states.push(next)
 versions.push(before)
 raw=current
 unit=next
}

for(let i=0;i<60;i++){
 const key=(2019+Math.floor(i/12))+'-'+String(i%12+1).padStart(2,'0')
 let bill=applyMeters({tenantName:'Fictional resident',rentAmount:13000,rentStatus:'unpaid',garbageBill:100},
   {elec:{previous:i*80,current:i*80+80,rate:5.55},water:{previous:i*9,current:i*9+9,rate:3.12}})
 await save(key,bill)
 for(const day of ['01','05']){
   bill=addPayment(bill,{amount:6500,date:key+'-'+day,method:'UPI',reference:crypto.randomUUID().slice(0,12)})
   await save(key,bill)
 }
 if([11,35,59].includes(i)){
   timeline.push({years:(i+1)/12,versions:versions.length,oldCurrent:size(unit),current:size(raw),
      oldBytes,newBytes,oldHistory:Math.ceil(oldBytes/versions.length),history:Math.ceil(newBytes/versions.length)})
 }
}
for(let i=versions.length-1;i>=0;i--){
 unit=await previousUnit(versions[i],unit)
 assert.deepEqual(unit,states[i])
}
console.table(timeline)
const last=timeline.at(-1)
assert.ok(last.newBytes<last.oldBytes*0.4 && last.current<last.oldCurrent*0.4)
console.log('PASS 180 versions reconstructed. Payload reduction (%)', {
 current: Math.round(100*(1-last.current/last.oldCurrent)),history: Math.round(100*(1-last.newBytes/last.oldBytes))})

// Include the daily backup, all previous log years, one log and one three-row history
// page per owner per day. Peak assumes a bill and two payments for every unit on
// ONE day plus two log writes per owner. Monthly transfer includes one such peak.
// Do not assume compressed document sizes are billed bytes. Reserve per-doc space
// for paths, savedAt, metadata and indexes, and add 35% transfer overhead.
function model({years,versions,current,history,oldCurrent,oldHistory},
 {owners=120,buildings=240,units=2016,opens=4,logKiB=32,legacy=false,peakDays=1,fallback=false}={}){
 if(legacy){current=oldCurrent;history=oldHistory}
 const changes=units*3, replay=legacy||fallback?units*2:0, logs=buildings*years
 const top=owners+buildings, revisions=units*versions
 const backup=top+units+logs+changes+replay+Math.ceil(revisions/1000)+Math.ceil(units/1000)+
  Math.ceil(logs/1000)+Math.ceil((units+logs+changes+replay)/100)+24
 const visits=opens*(units+2*buildings+2*owners)
 const reads=backup+visits+3*changes+8*owners
 const writes=2*changes+2*owners
 const stored=Math.ceil((top*16384+units*(current+8192)+revisions*(history+1280)+logs*(logKiB+2)*1024)/MiB)
 const regular=(opens+1)*(units*(current+512)+top*2048)+3*owners*(history+512)+(owners+logs)*logKiB*1024
 const peak=changes*(current+512)+(changes+replay)*(history+512)
 const out=Math.ceil((regular*31+peakDays*peak)*1.35/MiB)
 const hostingMB=Math.ceil(owners*opens*480*31/1000)
 const ratio=Math.max(reads/50000,writes/20000,stored/1024,out/10240,hostingMB/10000)
 return {years,owners,units,reads,writes,storedMiB:stored,outMiB:out,hostingMB,
   result:ratio>=1?'over':ratio>=.75?'review':'within'}
}
const scenarios={year1:model(timeline[0]),year3:model(timeline[1]),year5:model(last),
 prior5:model(last,{legacy:true}),pilot5:model(last,{owners:100,units:1200,buildings:150}),
 lateCommit5:model(last,{fallback:true}),largeLogs5:model(last,{logKiB:128}),frequent5:model(last,{opens:8}),
 moreUnits5:model(last,{units:3000})}
console.table(scenarios)
assert.ok(scenarios.year5.storedMiB < scenarios.prior5.storedMiB)
assert.equal(scenarios.prior5.result,'over')
assert.equal(scenarios.moreUnits5.result,'over')
