'use strict';
const fs = require('node:fs');
const crypto = require('node:crypto');
const {spawn} = require('node:child_process');
const {setTimeout: delay} = require('node:timers/promises');
const {createInterface} = require('node:readline');
const {createMesh,validateConfig} = require('../../host/tailnet');
const {envelope} = require('./pair');
const home = process.env.HOME + '/.agentreminder';
const log = (...args) => console.log(new Date().toISOString().slice(11,19),...args);
const sr = async (path, body) => {
  const response = await fetch('http://127.0.0.1:47321/' + path, body ?
    { method:'POST', body:JSON.stringify(body), headers:{'content-type':'application/json'} } : {});
  if (!response.ok) throw Error('Local service ' + response.status);
  return response.json();
};
async function run() {
  const { token, mac, noise } = JSON.parse(fs.readFileSync(0));
  const status = await sr('status');
  if (status.usbDevices.length !== 1 || status.pending.length) throw Error('USB or approval busy');
  const board = status.usbDevices[0].info;
  if (board.id!==process.env.SR_TEST_BOARD || board.fw!=='0.3.39') throw Error('Verify firmware');
  const paired = JSON.parse(fs.readFileSync(home+'/config.json')).pairedDevices.find(p=>p.id===board.id);
  const { enable,disable } = envelope(board,paired,token,noise);
  const dir = fs.mkdtempSync('/private/tmp/sr-wg-');
  const helper = spawn(home+'/app/host/smart-mesh',[],{stdio:['pipe','pipe','ignore']});
  let snap = {}, mesh, sent=false, last=0;
  let count=0;
  process.once("SIGTERM", () => fs.closeSync(fs.openSync(process.env.MLROOT+"/stop","a")));
  const logids = new Map();
  const notes = new Map();
  const hub = { deviceMessages:notes, voice:{routes:new Map()}, pairings:()=>[paired],
    recentNotifications:()=>[...notes.values()],
    markNotificationsRead(ids) { for (const id of ids) if(notes.has(id)) {
      notes.get(id).unread = false; log('READ',logids.get(id));
    }}};
  const observeBoard = ({from,ack,sent})=>{
    if (!last || Date.now()-last>7500) log('PAIRED POLL',snap.peers.includes(from), 'after gap',last ? Date.now()-last : 0);
    last=Date.now();
    if(sent) log('CARD',logids.get(sent));
    if(ack) log('DELIVERED',logids.get(ack));
  };
  createInterface({input:helper.stdout}).on('line',line=>{
    const state=JSON.parse(line);
    if (state.listen && Array.isArray(state.peers)) {
      if (state.listen!==snap.listen || JSON.stringify(state.peers)!==JSON.stringify(snap.peers)) log('tsnet peers',state.peers.length);
      snap=state;
      if(mesh) void mesh.refresh();
    }
  });
  const issue=()=>{
    const id=crypto.randomUUID(), ts=Date.now();
    const title='Tailnet '+String(++count).padStart(2,'0');
    logids.set(id,title);
    notes.set(id,{id,ts,unread:true,title,agent:'codex',conversation:title,project:'SmartReminder',host:'SR Mac',detail:'微雪独立组网验收 · '+title,kind:'done'});
    log('QUEUED',title);
  };
  try {
    helper.stdin.write(JSON.stringify({Token:mac,Directory:dir})+'\n');
    for(let n=0;!snap.listen && n<150 && helper.exitCode===null;n++) await delay(500);
    if(!snap.listen) throw Error('No tsnet address');
    mesh=createMesh({...validateConfig({key:crypto.randomBytes(32).toString('hex')}),bridge:dir,observeBoard},
      hub,()=>{},async()=>snap);
    await mesh.start();
    await delay(1000);
    if(!mesh.status().listening) throw Error('No listener');
    issue();
    sent=true;
    const result=await sr('raw',enable);
    log('sealed profile routed',result.delivered);
    for(let n=0;n<1200 && helper.exitCode===null;n++) {
      if(fs.existsSync(process.env.MLROOT+'/stop')) break;
      if(fs.existsSync(process.env.MLROOT+'/next')) {fs.unlinkSync(process.env.MLROOT+'/next');issue();}
      await delay(1000);
    }
  } finally {
    if(sent) {
      for(let i=0;i<3;i++) { await sr('raw',disable).catch(()=>{});await delay(1000); }
      log('Removal sent');
    }
    if(mesh) await mesh.close();
    helper.stdin.end();
    await delay(2000);
    if(helper.exitCode===null) helper.kill('SIGTERM');
    await delay(500);
    if(helper.exitCode!==null) fs.rmSync(dir,{recursive:true,force:true});
  }
}
run().catch(e=>{console.error('Lab:',e.message.slice(0,80));process.exitCode=1;});
