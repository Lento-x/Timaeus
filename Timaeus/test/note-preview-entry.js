/* Copied only into an isolated test build. Set the profile before the real
 * main process acquires its single-instance lock or reads any preferences. */
'use strict';
const {app,screen} = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const name = 'Timaeus Notes Preview';
const profile = path.join(app.getPath('appData'),name);
const scratch = path.join(profile,'Temp');
fs.mkdirSync(scratch,{recursive:true});
app.setName(name);
app.setPath('userData',profile);
app.setPath('sessionData',profile);
app.setPath('temp',scratch);
process.env.TMP = process.env.TEMP = scratch;
app.setAppUserModelId('Timaeus.Notes.Preview');
app.on('browser-window-created',(_event,win)=>{
  win.on('page-title-updated',(event,title)=>{
    event.preventDefault();
    win.setTitle(title+' · 笔记预览');
  });
});
app.whenReady().then(()=>{
  const state = path.join(profile,'window-state.json');
  if (fs.existsSync(state)) return;
  const primary = screen.getPrimaryDisplay();
  const left = screen.getAllDisplays().find(d=>d.id!==primary.id &&
    d.bounds.x+d.bounds.width<=primary.bounds.x && d.workArea.width>=800 && d.workArea.height>=560);
  if (!left) return;
  const box = left.workArea;
  const bounds = {x:box.x+32,y:box.y+28,width:Math.min(1140,box.width-72),height:Math.min(795,box.height-64)};
  try { fs.writeFileSync(state,JSON.stringify(bounds),{flag:'wx'}); }
  catch (error) { if (error.code!=='EEXIST') throw error; }
});
require('./main');
