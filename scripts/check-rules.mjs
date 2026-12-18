import {initializeApp} from 'firebase/app'
import {connectAuthEmulator, getAuth, sendEmailVerification, applyActionCode, createUserWithEmailAndPassword} from 'firebase/auth'
import {deleteDoc, updateDoc, setLogLevel, connectFirestoreEmulator, getFirestore, doc, writeBatch, getDocFromServer, setDoc, serverTimestamp, collection, getDocsFromServer, runTransaction, terminate} from 'firebase/firestore'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
setLogLevel('error')
async function client(login=true){
 const app=initializeApp({projectId:'demo-oak-lodge',apiKey:'demo'},randomUUID())
 const auth=getAuth(app),db=getFirestore(app)
 connectAuthEmulator(auth,'http://127.0.0.1:9099',{disableWarnings:true})
 connectFirestoreEmulator(db,'127.0.0.1',8087)
 const uid=login&&(await createUserWithEmailAndPassword(auth,randomUUID()+'@example.com',randomUUID())).user.uid
 return {db,uid}
}
const {db,uid}=await client()
const {db:other,uid:otherUid}=await client()
const {db:anon}=await client(false)
try {
 const base='buildings/'+uid
 const profile=doc(db,'users',uid)
 const profileData={displayName:'Example',email:getAuth(db.app).currentUser.email,createdAt:serverTimestamp()}
 await setDoc(profile,profileData)
 await assert.rejects(getDocFromServer(doc(other,'users',uid)),{code:'permission-denied'})
 await assert.rejects(updateDoc(profile,{email:'different@example.com'}),{code:'permission-denied'})
 await assert.rejects(setDoc(doc(other,'buildings',otherUid),{ownerId:otherUid,unitIds:['a','a'],shape:'stacked',name:'Duplicate',createdAt:serverTimestamp()}),{code:'permission-denied'})
 const deniedUnverified={code:'permission-denied'}
 const request={kind:'Privacy',message:'Example only',submittedAt:serverTimestamp()}
 const support=doc(db,'support',uid)
 await assert.rejects(setDoc(support,request),deniedUnverified)
 await assert.rejects(setDoc(doc(db,base),{ownerId:uid,name:'Test',unitIds:['a'],createdAt:serverTimestamp(),shape:'stacked'}),deniedUnverified)
 const annex={ownerId:uid,name:'Annex',unitIds:['0-1'],createdAt:serverTimestamp(),shape:'stacked'}
 const second='buildings/~2~'+uid
 await assert.rejects(setDoc(doc(db,second),annex),deniedUnverified)
 const auth=getAuth(db.app)
 await sendEmailVerification(auth.currentUser)
 const {oobCodes}=await (await fetch('http://127.0.0.1:9099/emulator/v1/projects/demo-oak-lodge/oobCodes')).json()
 await applyActionCode(auth,oobCodes.find(c=>c.email===auth.currentUser.email).oobCode)
 await auth.currentUser.reload()
 await auth.currentUser.getIdToken(true)
 await setDoc(support,request)
 await assert.rejects(getDocFromServer(doc(other,'support',uid)),deniedUnverified)
 await assert.rejects(setDoc(support,request),deniedUnverified)
 await assert.rejects(setDoc(doc(db,base),{ownerId:uid,name:'Test',unitIds:['a','a'],createdAt:serverTimestamp(),shape:'stacked'}),deniedUnverified)
 const ids=Array.from({length:80},(_,i)=>'0-'+(i+1))
 const batch=writeBatch(db)
 batch.set(doc(db,base),{ownerId:uid,unitIds:ids,shape:'stacked',createdAt:serverTimestamp(),name:'Test'})
 const unit={name:'Test',floorLevel:0,floorName:'Test',type:'',contact:'',elecUnit:'',waterConn:'',garbageId:'',isPrivate:false,rentCycles:[],tenants:[],monthlyRecords:{}}
 const refs=ids.map(id=>doc(db,base,'units',id))
 refs.forEach(ref=>batch.set(ref,unit))
 await batch.commit()
 assert.equal((await getDocsFromServer(collection(db,base,'units'))).size,80)
 await runTransaction(db,async tx=>{
   await Promise.all(refs.map(ref=>tx.get(ref)))
   refs.forEach(ref=>{
     tx.set(doc(ref,'history','v1'),{before:unit,savedAt:serverTimestamp()})
     tx.update(ref,{name:'Updated'})
   })
 })
 const denied={code:'permission-denied'}
 const activity=doc(db,base,'operations','2026')
 const entry={id:randomUUID(),kind:'Maintenance',status:'Open',category:'Normal',amount:0,date:'2026-01-01',title:'Repair',notes:'',unitId:'0-1',due:'',task:''}
 await setDoc(activity,{events:[entry]})
 for(const client of [other,anon]) {
   await assert.rejects(getDocFromServer(doc(client,activity.path)),denied)
   await assert.rejects(setDoc(doc(client,activity.path),{events:[entry,entry]}),denied)
 }
 await assert.rejects(getDocsFromServer(collection(db,base,'operations')),denied)
 await assert.rejects(deleteDoc(activity),denied)
 await assert.rejects(setDoc(activity,{events:[]}),denied)
 await assert.rejects(setDoc(activity,{events:[{...entry,title:'changed'},entry]}),denied)
 await assert.rejects(setDoc(activity,{events:[entry,{...entry,amount:-1}]}),denied)
 await assert.rejects(setDoc(doc(db,base,'operations','2025'),{events:[entry]}),denied)
 await setDoc(activity,{events:[entry,{...entry,status:'Done'}]})
 // Seed a near-full fictional year in the emulator, then use the normal client.
 const logName='projects/demo-oak-lodge/databases/(default)/documents/'+base+'/operations/2025'
 const sample={...entry,date:'2025-08-31',notes:'x'.repeat(240)}
 const values=Array.from({length:499},()=>({...sample,id:randomUUID()}))
 const seedYear=await fetch('http://127.0.0.1:8087/v1/projects/demo-oak-lodge/databases/(default)/documents:commit',{
   method:'POST',headers:{Authorization:'Bearer owner','Content-Type':'application/json'},
   body:JSON.stringify({writes:[{update:{name:logName,fields:{events:{arrayValue:{values:values.map(row=>({
     mapValue:{fields:Object.fromEntries(Object.entries(row).map(([k,v])=>[k,typeof v==='number'?{integerValue:String(v)}:{stringValue:v}]))}
   }))}}}},currentDocument:{exists:false}}]})
 })
 assert.equal(seedYear.status,200)
 const fullLog=doc(db,base,'operations','2025')
 await setDoc(fullLog,{events:[...values,sample]})
 await assert.rejects(setDoc(fullLog,{events:[...values,sample,sample]}),denied)
 assert.equal((await getDocFromServer(fullLog)).data().events.length,500)
 console.log('PASS near-full year, entry 500 accepted, 501 denied')
 console.log('PASS annual log isolation, no listing, validation and append-only changes')
 await assert.rejects(getDocFromServer(doc(other,base)),denied)
 await assert.rejects(getDocFromServer(doc(other,base,'units',ids[0])),denied)
 await assert.rejects(setDoc(doc(other,base,'units',ids[0]),unit),denied)
 await assert.rejects(setDoc(doc(db,base,'units','extra'),unit),denied)
 await assert.rejects(getDocsFromServer(collection(db,'Ledger')),denied)
 assert.equal((await getDocFromServer(refs[0])).data().name,'Updated')
 await assert.rejects(getDocFromServer(doc(anon,base)),denied)
 await assert.rejects(getDocsFromServer(collection(anon,base,'units')),denied)
 await assert.rejects(setDoc(doc(anon,base,'units',ids[0]),unit),denied)
 await assert.rejects(updateDoc(doc(db,base),{ownerId:otherUid}),denied)
 await assert.rejects(updateDoc(doc(db,base),{unitIds:['other']}),denied)
 await assert.rejects(deleteDoc(doc(db,base)),denied)
 await assert.rejects(deleteDoc(refs[0]),denied)
 const version=doc(refs[0],'history','v1')
 assert.equal((await getDocFromServer(version)).data().before.name,'Test')
 await assert.rejects(deleteDoc(version),denied)
 await assert.rejects(updateDoc(version,{before:unit}),denied)
 await assert.rejects(getDocFromServer(doc(other,version.path)),denied)
 await assert.rejects(setDoc(doc(db,base,'requests','x'),{title:'Fake',status:'open'}),denied)
 await assert.rejects(setDoc(doc(db,base,'ledger','x'),{unitId:'a',billingMonth:'2026-01',rentAmount:1,electricity:0,water:0,garbage:0,rentStatus:'paid'}),denied)
 for(const id of ['Units','Tenants','Ledger']) {
   await assert.rejects(getDocFromServer(doc(db,id,'x')),denied)
   await assert.rejects(setDoc(doc(db,id,'x'),{}),denied)
 }
 const old='buildings/older-'+uid
 const seed=await fetch('http://127.0.0.1:8087/v1/projects/demo-oak-lodge/databases/(default)/documents:commit',{
   method:'POST',headers:{Authorization:'Bearer owner','Content-Type':'application/json'},
   body:JSON.stringify({writes:[['',{ownerId:{stringValue:uid}}],['/units/first',{name:{stringValue:'Original'}}]].map(([suffix,fields])=>({
     update:{name:'projects/demo-oak-lodge/databases/(default)/documents/'+old+suffix,fields}
   }))})
 })
 assert.equal(seed.status,200)
 const first=doc(db,old,'units','first')
 await setDoc(first,{...unit,monthlyRecords:{'2026-01':{rentAmount:0},'2026-02':{rentAmount:500}}})
 assert.equal((await getDocFromServer(first)).data().monthlyRecords['2026-01'].rentAmount,0)
 await assert.rejects(setDoc(doc(db,old,'units','extra'),unit),denied)
 await assert.rejects(setDoc(doc(other,old,'units','first'),unit),denied)
 const extra=writeBatch(db)
 extra.set(doc(db,second),annex)
 extra.set(doc(db,second,'units','0-1'),{...unit,name:'Annex 1'})
 await extra.commit()
 const raced=writeBatch(db)
 raced.set(doc(db,second),annex)
 raced.set(doc(db,second,'units','0-1'),unit)
 await assert.rejects(raced.commit(),denied)
 assert.equal((await getDocFromServer(doc(db,second,'units','0-1'))).data().name,'Annex 1')
 assert.equal((await getDocFromServer(first)).data().monthlyRecords['2026-02'].rentAmount,500)
 await assert.rejects(setDoc(doc(db,'buildings','~2~'+otherUid),annex),denied)
 await assert.rejects(setDoc(doc(db,'buildings','~4~'+uid),annex),denied)
 await assert.rejects(setDoc(doc(db,'buildings','~3~'+uid),{...annex,ownerId:otherUid}),denied)
 await assert.rejects(getDocFromServer(doc(other,second)),denied)
 await assert.rejects(setDoc(doc(other,second,'units','0-1'),unit),denied)
 await assert.rejects(deleteDoc(doc(db,second)),denied)
 console.log('PASS multi-building ownership, collisions, unverified and unallocated slots')
 console.log('PASS 80 units, isolation, profiles, deletes, unused paths, older workspace edits and list restrictions')
}finally{await Promise.all([terminate(db),terminate(other),terminate(anon)])}
