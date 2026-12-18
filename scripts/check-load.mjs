// Node 24+. A demo-only integration test. Never import the production Firebase bootstrap.
import { addPayment, applyMeters, paymentSummary } from '../src/domain/billing.js'
import { makeEntry, latestEntries, expenseTotal, renewals } from '../src/domain/operations.js'
import { packHistory, unpackHistory } from '../src/domain/history.js'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { randomUUID } from 'node:crypto'
import { initializeApp, deleteApp } from 'firebase/app'
import { getAuth, connectAuthEmulator, createUserWithEmailAndPassword, sendEmailVerification, applyActionCode } from 'firebase/auth'
import { getFirestore, connectFirestoreEmulator, doc, getDocFromServer, setDoc, serverTimestamp, setLogLevel, terminate } from 'firebase/firestore'
import { performance } from 'node:perf_hooks'

const projectId='demo-oak-lodge'
assert.equal(process.env.GCLOUD_PROJECT,projectId)
assert.equal(process.env.FIRESTORE_EMULATOR_HOST,'127.0.0.1:8087')
assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST,'127.0.0.1:9099')
setLogLevel('error')
const local='http://127.0.0.1:9099'
const count=120, group=12
const clients=Array.from({length:count},(_,i)=>{
 const app=initializeApp({projectId,apiKey:'demo'},randomUUID())
 const auth=getAuth(app),db=getFirestore(app)
 connectAuthEmulator(auth,local,{disableWarnings:true})
 connectFirestoreEmulator(db,'127.0.0.1',8087)
 return {app,auth,db,i,email:randomUUID()+'@example.com',size:i%20===0?80:i%4===0?24:8}
})
// Load the actual production store once per Firebase app. Only its db import changes.
globalThis.oakDemoDBs=clients.map(c=>c.db)
const storeURL=new URL('../src/services/buildingStore.js',import.meta.url)
registerHooks({
 resolve(spec,ctx,next){
  if(ctx.parentURL?.startsWith(storeURL.href+'?')){
   if(spec==='../config/firebase')return {url:'data:text/javascript,export const db=globalThis.oakDemoDBs['+new URL(ctx.parentURL).searchParams.get('client')+']',shortCircuit:true}
   if(spec.startsWith('../'))return next(spec+'.js',ctx)
  }
  return next(spec,ctx)
 }
})
const started=performance.now()
async function phase(label,fn,parallel=group){
 const start=performance.now(),samples=[],errors=[]
 let n=0
 await Promise.all(Array.from({length:parallel},async()=>{
  while(n<count){
   const c=clients[n++],t=performance.now()
   try{await fn(c);samples.push(performance.now()-t)}
   catch(e){if(!errors.length)console.error(label,e.code||e.name,e.message.slice(0,190));errors.push(e)}
  }
 }))
 samples.sort((a,b)=>a-b)
 const q=p=>Math.round(samples[Math.ceil(samples.length*p)-1]||0)
 const row={parallel,passed:samples.length,failed:errors.length,p50:q(.5),p95:q(.95),max:q(1),totalMs:Math.round(performance.now()-start)}
 console.log(label,JSON.stringify(row))
 assert.equal(errors.length,0,label)
}
try{
 await phase('signup',async c=>{
  c.store=await import(storeURL.href+'?client='+c.i)
  const {user}=await createUserWithEmailAndPassword(c.auth,c.email,randomUUID()+'A7!')
  c.uid=user.uid
  await setDoc(doc(c.db,'users',c.uid),{displayName:'Sample '+c.i,email:c.email,createdAt:serverTimestamp()})
  assert.equal(await c.store.loadOwnedBuilding(c.uid),null)
  await sendEmailVerification(user)
 })
 const {oobCodes}=await (await fetch(local+'/emulator/v1/projects/'+projectId+'/oobCodes')).json()
 await phase('verify',async c=>{
  const action=oobCodes.find(a=>a.email===c.email&&a.requestType==='VERIFY_EMAIL')
  assert.ok(action)
  await applyActionCode(c.auth,action.oobCode)
  await c.auth.currentUser.reload()
  await c.auth.currentUser.getIdToken(true)
  assert.equal(c.auth.currentUser.emailVerified,true)
 })
 await phase('create',async c=>{
  c.house=await c.store.createOwnedBuilding(c.uid,{name:'House '+c.i,floors:Array.from({length:c.size/8},(_,level)=>({level,unitCount:8}))})
  assert.equal(c.house.units.length,c.size)
 })
 await phase('simultaneousOpen',async c=>{
  c.house=await c.store.loadOwnedBuilding(c.uid)
  assert.equal(c.house.id,c.uid)
  assert.equal(c.house.units.length,c.size)
  assert.equal(c.house.name,'House '+c.i)
 },count)
 await phase('bulk12Months',async c=>{
  const next=c.house.units.map((u,j)=>{
   const name='Fiction '+c.i+' '+u.id
   const monthlyRecords=Object.fromEntries(Array.from({length:12},(_,m)=>['2026-'+String(m+1).padStart(2,'0'),{
    tenantName:name,rentAmount:10000+c.i,elecBill:j+100,waterBill:12,garbageBill:0,rentStatus:m===11?'unpaid':'paid'
   }]))
   return {...u,tenants:[{id:'stay',name,joinMonth:'2026-01',leaveMonth:null,phone:''}],rentCycles:[{startMonth:'2026-01',endMonth:null,amount:10000+c.i}],monthlyRecords}
  })
  c.saved=await c.store.saveUnits(c.uid,next)
  assert.equal(c.saved.length,c.size)
 })
 await phase('simultaneousPayment',async c=>{
  const u=c.saved[0],bill=u.monthlyRecords['2026-12']
  await c.store.saveUnit(c.uid,{...u,monthlyRecords:{...u.monthlyRecords,'2026-12':{...bill,rentStatus:'paid'}}})
 },count)
 await phase('staleConflict',async c=>{
  await assert.rejects(c.store.saveUnit(c.uid,c.saved[0]),/changed since/)
 })
 await phase('isolation',async c=>{
  const neighbor=clients[(c.i+1)%count]
  await assert.rejects(getDocFromServer(doc(c.db,'buildings',neighbor.uid,'units','0-1')),{code:'permission-denied'})
 })
 await phase('rentDay',async c=>{
  const b=await c.store.loadOwnedBuilding(c.uid)
  const changes=b.units.filter(u=>u.id!=='0-1').map(u=>({...u,monthlyRecords:{
   ...u.monthlyRecords,'2026-12':{...u.monthlyRecords['2026-12'],rentStatus:'paid'}
  }}))
  assert.equal((await c.store.saveUnits(c.uid,changes)).length,c.size-1)
 },count)
 let bytes=0
 await phase('reloadHistory',async c=>{
  const b=await c.store.loadOwnedBuilding(c.uid)
  assert.equal(b.units.length,c.size)
  for(const u of b.units){
   assert.equal(Object.keys(u.monthlyRecords).length,12)
   for(const [m,bill] of Object.entries(u.monthlyRecords)){
    assert.equal(bill.tenantName,'Fiction '+c.i+' '+u.id)
    assert.equal(bill.rentAmount,10000+c.i)
    assert.match(m,/^2026-/)
    assert.equal(bill.rentStatus,'paid')
   }
   bytes+=Buffer.byteLength(JSON.stringify(u.original))
  }
  const {rows}=await c.store.historyPage(c.uid,c.saved[0].id)
  assert.ok(b.units[0].original.monthlyRecords.gzipV1)
  assert.ok(b.units[0].original.monthlyRecords.depth)
  await assert.rejects(c.store.historyPage(c.uid,c.saved[0].id,null,c.saved[0].original),/does not match/)
  assert.equal(rows.length,2)
  assert.equal(rows[0].unit.monthlyRecords['2026-12'].rentStatus,'unpaid')
  assert.deepEqual(rows[1].unit.monthlyRecords,{})
 },count)
 await phase('secondBuilding',async c=>{
  const list=await c.store.listOwnedBuildings(c.uid)
  const second=await c.store.createOwnedBuilding(c.uid,{name:'Annex '+c.i,floors:[{level:0,unitCount:2}]},list)
  assert.equal(second.id,'~2~'+c.uid)
  const changes=second.units.map((u,j)=>{
   const name='Annex tenant '+c.i+' '+j
   const bills=Object.fromEntries(Object.entries(c.saved[0].monthlyRecords).map(([m,bill])=>[
    m,addPayment(applyMeters({...bill,tenantName:name,rentAmount:8000+c.i,rentStatus:'unpaid'},
      {elec:{previous:1.125,current:3.625,rate:4.55},water:{previous:1,current:2,rate:9}}),
      {date:'2025-12-01',method:'Cash',amount:500.01})
   ]))
   return {...u,tenants:[{id:'other',name,joinMonth:'2026-01',leaveMonth:null,phone:''}],monthlyRecords:bills}
  })
  const first=await c.store.saveUnits(second.id,changes)
  await c.store.saveUnits(second.id,first.map(u=>({...u,monthlyRecords:Object.fromEntries(
    Object.entries(u.monthlyRecords).map(([m,bill])=>[m,addPayment(bill,
      {date:'2025-12-02',method:'UPI',amount:7499.99+c.i,reference:'Final'})])
  )})))
 },group)
 await phase('switchAndCompare',async c=>{
  const next='~2~'+c.uid
  await assert.rejects(c.store.loadOwnedBuilding(c.uid),/Select a building/)
  const second=await c.store.loadOwnedBuilding(c.uid,next)
  assert.equal(second.units.length,2)
  assert.equal(second.name,'Annex '+c.i)
  for(const [j,u] of second.units.entries()) {
   assert.equal(Object.keys(u.monthlyRecords).length,12)
   for(const bill of Object.values(u.monthlyRecords)){
    assert.equal(bill.rentAmount,8000+c.i)
    assert.equal(bill.payments.length,2)
    assert.equal(paymentSummary(bill).due,0)
    assert.equal(bill.elecBill,11.38)
    assert.equal(bill.meters.water.charge,9)
    assert.equal(bill.tenantName,'Annex tenant '+c.i+' '+j)
    assert.equal(bill.rentStatus,'paid')
   }
   bytes+=Buffer.byteLength(JSON.stringify(u.original))
  }
  const before=await c.store.historyPage(next,'0-1')
  assert.equal(paymentSummary(before.rows[0].unit.monthlyRecords['2026-12']).due,7499.99+c.i)
  const original=await c.store.loadOwnedBuilding(c.uid,c.uid)
  assert.equal(original.units.find(u=>u.id==='0-1').monthlyRecords['2026-12'].rentAmount,10000+c.i)
  const neighbor=clients[(c.i+1)%count]
  await assert.rejects(c.store.historyPage('~2~'+neighbor.uid,'0-1'),{code:'permission-denied'})
 },count)
 let rawBytes=0,packedBytes=0
 await phase('repairsExpenses',async c=>{
  const year='2025',units=c.house.units
  const issue=makeEntry({kind:'Maintenance',date:'2025-01-01',title:'Repair',category:'Urgent',status:'Open',unitId:'0-1'},year,units,[])
  const initial=await c.store.readLog(c.uid,year)
  assert.deepEqual(initial,[])
  const opened=await c.store.appendEntry(c.uid,year,initial,issue)
  const cost=makeEntry({...issue,kind:'Expense',amount:'57.25',category:'Repairs',status:'Paid',task:issue.id},year,units,opened)
  const saved=await c.store.appendEntry(c.uid,year,opened,cost)
  assert.deepEqual(await c.store.appendEntry(c.uid,year,opened,cost),saved)
  await assert.rejects(c.store.appendEntry(c.uid,year,opened,{...cost,id:randomUUID()}),/Refresh/)
  const completed=makeEntry({...issue,status:'Done'},year,units,saved,issue)
  await c.store.appendEntry(c.uid,year,saved,completed)
  const events=await c.store.readLog(c.uid,year)
  const active=latestEntries(events)
  assert.equal(active.length,2)
  assert.equal(expenseTotal(active),57.25)
  assert.equal(active.find(e=>e.kind==='Maintenance').status,'Done')
  assert.deepEqual(await c.store.readLog('~2~'+c.uid,year),[])
  await assert.rejects(c.store.readLog(clients[(c.i+1)%count].uid,year),{code:'permission-denied'})
  assert.equal(renewals(units.map(u=>({...u,rentCycles:[{startMonth:'2025-01',endMonth:'2026-12'}]})),'2026-11').length,c.size)
  const sample=await unpackHistory(c.saved[0].original)
  const packed=await packHistory(sample)
  assert.deepEqual(await unpackHistory(packed),sample)
  rawBytes+=Buffer.byteLength(JSON.stringify(sample))
  packedBytes+=Buffer.byteLength(JSON.stringify(packed))
 },group)
 assert.ok(packedBytes<rawBytes)
 console.log('PASS sample current unit bytes',{rawBytes,packedBytes})
 const units=clients.reduce((a,c)=>a+c.size+2,0)
 console.log('PASS',JSON.stringify({owners:count,buildings:count*2,units,bills:units*12,unitJsonBytes:bytes,elapsedMs:Math.round(performance.now()-started)}))
}finally{
 await Promise.all(clients.map(async c=>{await terminate(c.db);await deleteApp(c.app)}))
 delete globalThis.oakDemoDBs
}
