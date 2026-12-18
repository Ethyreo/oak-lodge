import test from 'node:test';
import assert from 'node:assert/strict';
import { renewals, renewalCalendar, latestEntries, expenseTotal, logCSV, makeEntry } from './operations.js';
import { packHistory, unpackHistory } from './history.js';

const unit = { id:'0-1', name:'Maple', rentCycles:[{startMonth:'2023-02',endMonth:'2024-02'}] };
const issue = { kind:'Maintenance', unitId:unit.id, date:'2024-02-29', due:'2024-03-03', status:'Open', category:'Urgent', title:'Tap' };
const expense = { kind:'Expense', unitId:unit.id, date:'2024-02-29', amount:0.1, title:'=formula', category:'Repairs', status:'Paid' };
const make = (form,events=[],original=null) => makeEntry(form,'2024',[unit],events,original);

test('Fixed end dates, running renewals, horizon, year wrap and private units', () => {
    assert.equal(renewals([unit],'2023-11',2).length,0);
    assert.equal(renewals([unit],'2023-11',3).length,1);
    assert.equal(renewals([unit],'2024-02',0)[0].overdue,false);
    assert.equal(renewals([unit],'2024-03')[0].overdue,true);
    assert.equal(renewals([{...unit,isPrivate:true}],'2024-03').length,0);
    assert.equal(renewals([{...unit,rentCycles:[...unit.rentCycles,{startMonth:'2024-03',endMonth:null}]}],'2024-02').length,0);
});

test('Leap day calendar excludes tenant details and blocks new properties via line breaks', () => {
    const rows = renewals([{...unit,tenants:[{name:'Sensitive'}]}],'2024-01');
    const ics = renewalCalendar({name:'🏘'.repeat(60)+'\r\nATTENDEE:extra'},rows);
    assert.match(ics,/DTSTART;VALUE=DATE:20240229/);
    assert.match(ics,/TRIGGER:-P7D/);
    assert.doesNotMatch(ics,/Sensitive|\r\nATTENDEE/);
    for (const line of ics.split('\r\n')) assert.ok(new TextEncoder().encode(line).length<=75);
});

test('Repair costs counted once, including edit, void and correction', () => {
    const repair=make(issue);
    const paid=make({...expense,task:repair.id},[repair]);
    const other=make({...expense,amount:0.2},[repair,paid]);
    const history=[repair,paid,other];
    assert.equal(expenseTotal(latestEntries(history)),0.3);
    assert.throws(()=>make(expense,history),/Duplicate/);
    const voided=make({...paid,amount:0.1,status:'Void'},history,paid);
    history.push(voided);
    assert.equal(expenseTotal(latestEntries(history)),0.2);
    history.push(make({...voided,amount:0.12,status:'Paid'},history,voided));
    assert.equal(expenseTotal(latestEntries(history)),0.32);
    assert.throws(()=>make({...issue,unitId:''},history,repair),/linked/);
    assert.match(logCSV('Hill',latestEntries(history),[unit]),/"'=formula"/);
});

test('Invalid dates, amounts, references and limits reject without mutating history', () => {
    for(const date of ['2024-02-30','2023-02-12','', '2999-01-01']) assert.throws(()=>make({...issue,date}));
    for(const amount of [0,-1,1.123,100000001]) assert.throws(()=>make({...expense,amount}));
    assert.throws(()=>make({...expense,task:'other'}));
    assert.throws(()=>make({...issue,unitId:'other'}));
    assert.throws(()=>make({...issue,due:'2024-02-01'}));
    assert.throws(()=>make({...issue,title:' '}));
    assert.throws(()=>make(issue,Array(500).fill(issue)));
});

test('History compression preserves older records, exact payments and Unicode, rejects corruption',async()=>{
    const before={name:'Maple',monthlyRecords:Object.fromEntries(Array.from({length:240},(_,i)=>[
        (2000+Math.floor(i/12))+'-'+String(i%12+1).padStart(2,'0'),{rentAmount:i+0.11,tenantName:'नमस्ते 🏘',payments:[{amount:0.01,id:crypto.randomUUID()}]}
    ]))};
    const packed=await packHistory(before);
    assert.ok(packed.monthlyRecords.gzipV1);
    assert.deepEqual(await unpackHistory(packed),before);
    assert.deepEqual(await unpackHistory(before),before);
    await assert.rejects(unpackHistory({monthlyRecords:{gzipV1:'Not valid!'}}));
    assert.equal(await packHistory(unit),unit);
});
