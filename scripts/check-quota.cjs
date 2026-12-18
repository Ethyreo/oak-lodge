// Planning estimates only. No credentials, Firebase traffic or customer data.
'use strict'
const assert=require('node:assert/strict')
const MiB=1024**2
function model({owners,buildings=owners,units,versions=12,opens=4,rounds=1,replay=0,cold=false,downloadKB=480,docKiB=6}) {
  for(const n of [owners,buildings,units,versions,opens,rounds,replay,downloadKB]) assert.ok(Number.isSafeInteger(n)&&n>=0)
  const changes=units*rounds
  const history=units*versions+changes
  const current=units+owners+buildings
  // Room for root discovery, clock, query minimums and index batches.
  const backup=current+changes+replay+Math.ceil(history/1000)+Math.ceil(units/1000)+
    Math.ceil((changes+replay)/100)+20
  // Open with owner query, dependent building read and two extra profile/support reads.
  // Per edit reserve a transaction read and two dependent reads. One history view per owner.
  // Every open also visits each additional building, including a new unit query.
  const visit=units+2*buildings+2*owners
  const reads=backup+opens*visit+3*changes+11*owners
  const writes=changes*2+(cold?current:0)
  // Assumed average storage envelopes with index exemptions, including remaining indexes.
  const storageMiB=Math.ceil((current*Math.max(16,docKiB+2)+history*(docKiB+2))/1024)
  // Mean document size plus 25% transport allowance, every day for 31 days.
  const transferMiB=Math.ceil((backup+opens*visit+changes+11*owners)*docKiB*1.25*31/1024)
  // Measured initial gzip payload ~441 kB. Assume cold opens, with separate export stress case.
  const hostingMB=Math.ceil(owners*opens*downloadKB*31/1000)
  const fractions={reads:reads/50000,writes:writes/20000,storage:storageMiB/1024,
    transfer:transferMiB/10240,hosting:hostingMB/10000}
  const peak=Math.max(...Object.values(fractions))
  return {owners,buildings,units,backup,reads,writes,storageMiB,transferMiB,hostingMB,
    result:peak>=1?'over quota':peak>=.75?'review':'within model'}
}
const mixed={owners:120,units:1776}
const typical=model(mixed)
const overlapping=model({...mixed,replay:3552})
const heavy=model({...mixed,units:9600})
const onboarding=model({...mixed,versions:0,rounds:2,cold:true})
const older=model({...mixed,versions:60})
const allAssets=model({...mixed,downloadKB:720})
const twoBuildings=model({...mixed,buildings:240,units:2016,replay:4032})
const threeSmall=model({...mixed,buildings:360,units:2880})
const threeFull=model({...mixed,buildings:360,units:28800})
console.table({typical,overlapping,onboarding,older,heavy,allAssets,twoBuildings,threeSmall,threeFull})
// One billing update and two separate receipts per unit. This repeats daily for the transfer stress case.
const split={owners:120,buildings:240,units:2016,rounds:3,replay:4032,versions:36,docKiB:10}
const smallSplit=model({...split,owners:10,buildings:20,units:168,replay:336})
const largeSplit=model(split)
console.table({smallSplit,largeSplit})
assert.equal(smallSplit.result,'within model')
assert.equal(largeSplit.result,'over quota')
// Four cold opens daily across both properties. Keep billing documents at
// 10 KiB, model 4 KiB per compressed history copy plus 2 KiB index allowance.
// One log read and two changes per landlord each day. Average annual log
// 32 KiB. Backup scans current annual logs, replaying only recent history.
function revised(years,logKiB,historyKiB) {
  const {owners,units,buildings,opens=4,rounds,versions,replay,docKiB}=split
  const logs=years*buildings
  const changes=units*rounds
  const current=units+owners+buildings
  const revisions=units*versions+changes
  const backupLogs=logs+Math.ceil(logs/100)+Math.ceil(logs/1000)+1
  const reads=largeSplit.reads-7*owners+backupLogs+4*owners
  const writes=largeSplit.writes+2*owners
  const storageMiB=Math.ceil((current*16+revisions*(historyKiB+2)+logs*(logKiB+2))/1024)
  const currentRead=current+opens*(units+2*buildings+2*owners)+changes
  const historyRead=changes+replay+3*owners
  const transferMiB=Math.ceil((currentRead*docKiB+historyRead*historyKiB+(logs+owners)*logKiB)*1.25*31/1024)
  const hostingMB=largeSplit.hostingMB
  const peak=Math.max(reads/50000,writes/20000,storageMiB/1024,transferMiB/10240,hostingMB/10000)
  return {owners,reads,writes,storageMiB,transferMiB,hostingMB,result:peak>=1?'over quota':peak>=.75?'review':'within model'}
}
const optimized=revised(1,32,4)
const largerLogs=revised(2,64,6)
console.table({optimized,largerLogs})
assert.ok(optimized.transferMiB<largeSplit.transferMiB)
assert.ok(optimized.storageMiB<largeSplit.storageMiB)
assert.notEqual(optimized.result,'over quota')
assert.equal(twoBuildings.result,'within model')
assert.equal(threeSmall.result,'within model')
assert.equal(threeFull.result,'over quota')
assert.equal(typical.result,'within model')
assert.equal(overlapping.result,'within model')
assert.equal(onboarding.result,'within model')
assert.equal(older.result,'review')
assert.equal(heavy.result,'over quota')
assert.equal(allAssets.result,'over quota')
