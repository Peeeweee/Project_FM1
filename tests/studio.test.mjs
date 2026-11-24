import {test} from 'node:test';
import assert from 'node:assert/strict';
import {NoteRecorder,cleanNotes,midiFile,midiFileMultiTrack,exportChannelStems,groupTracks,quantizeNotes,wavFile,editorFrame,editorReply,infoReply,trackReply} from '../web/studio-core.mjs';
test('live recorder preserves free timing, note lengths and leading silence',()=>{
 const r=new NoteRecorder();r.start(1000);r.message([144,60,100],1234);r.message([128,60,0],1678);r.message([145,64,70],1900);const out=r.stop(2200);
 assert.equal(out.length,2);assert.equal(out[0].start,.234);assert.ok(Math.abs(out[0].duration-.444)<1e-10);assert.equal(out[1].channel,1);assert.ok(Math.abs(out[1].duration-.3)<1e-10);
});
test('zero-velocity note on releases a note and stopping ends held notes',()=>{
 const r=new NoteRecorder();r.start(0);r.message([144,60,80],10);r.message([144,60,0],20);r.message([144,61,90],25);const notes=r.stop(100);assert.equal(notes.length,2);assert.ok(Math.abs(notes[1].duration-.075)<1e-10);assert.equal(r.held.size,0);
});
test('project validation rejects oversized, malformed and out-of-range notes',()=>{
 assert.throws(()=>cleanNotes(Array(10001).fill({})));assert.throws(()=>cleanNotes([{start:-1,duration:1,pitch:60,velocity:90,channel:0}]));assert.throws(()=>cleanNotes([{start:0,duration:1,pitch:128,velocity:90,channel:0}]));
});
test('MIDI export has correct chunk sizes, tempo and paired note messages',()=>{
 const midi=midiFile([{id:'a',start:.125,duration:.375,pitch:60,velocity:96,channel:2}]);const v=new DataView(midi.buffer);assert.equal(new TextDecoder().decode(midi.slice(0,4)),'MThd');assert.equal(new TextDecoder().decode(midi.slice(14,18)),'MTrk');assert.equal(v.getUint32(18),midi.length-22);assert.deepEqual(Array.from(midi.slice(-4)),[0,255,47,0]);assert.ok(midi.includes(146));assert.ok(midi.includes(130));
});
test('WAV export trims and interleaves stereo PCM16 with correct headers',()=>{
 const a=new Float32Array(8000),b=new Float32Array(8000);a.fill(1);b.fill(-1);const bytes=wavFile([a,b],8000,.25,.5),v=new DataView(bytes.buffer);assert.equal(bytes.length,44+2000*4);assert.equal(v.getUint16(22,true),2);assert.equal(v.getUint32(24,true),8000);assert.equal(v.getInt16(44,true),32767);assert.equal(v.getInt16(46,true),-32768);assert.throws(()=>wavFile([a],8000,.9,.2));
});
test('SLOOP snapshot uses only documented read command framing',()=>{
 assert.deepEqual(editorFrame(27),[240,125,70,76,27,247]);assert.deepEqual(editorReply(editorFrame(1,[1,2]),1),[1,2]);assert.equal(editorReply(editorFrame(2,[1,2]),1),null);
});
test('SLOOP info and selected track parsing are bounded',()=>{
 const text=s=>Array.from(s,c=>c.charCodeAt(0)).concat(0),info=infoReply([...text('SLOOP 2.8.4'),1,71,50,64,63,...text('FM6'),4,12]);assert.equal(info.version,'SLOOP 2.8.4');assert.equal(info.proto,12);const tr=trackReply([0,1,0,2,81,64,0,1]);assert.equal(tr.tracks[0].level,81);assert.equal(tr.tracks[0].armed,1);assert.throws(()=>trackReply([0,99]));
});

test('duplicate imported note IDs are rejected',()=>{const n={id:'same',start:0,duration:1,pitch:60,velocity:90,channel:0};assert.throws(()=>cleanNotes([n,{...n,start:2}]),/unique ID/);});

test('groupTracks splits multi-channel SLOOP notes into labeled, color-coded tracks',()=>{
 const notes=[
  {id:'n1',start:0,duration:.25,pitch:36,velocity:110,channel:9,instrument:{kind:'drum',source:'device',track:4,preset:'808 Kit'}},
  {id:'n2',start:.5,duration:.5,pitch:48,velocity:95,channel:0,instrument:{kind:'melodic',source:'device',track:1,engine:'FM6',preset:'BASS 1'}},
  {id:'n3',start:1,duration:.5,pitch:60,velocity:90,channel:1,instrument:{kind:'melodic',source:'device',track:2,engine:'ANALOG',preset:'LEAD 1'}}
 ];
 const tracks=groupTracks(notes);
 assert.equal(tracks.length,3);
 assert.equal(tracks[0].channelNumber,1);
 assert.match(tracks[0].label,/Track 1.*BASS 1.*Ch 1/);
 assert.equal(tracks[2].kind,'drum');
 assert.equal(tracks[2].channelNumber,10);
 assert.equal(new Set(tracks.map(t=>t.color)).size,3);
});

test('quantizeNotes snaps to grid with strength and MPC swing non-destructively',()=>{
 const raw=[
  {id:'a',start:.02,duration:.2,pitch:60,velocity:100,channel:0},
  {id:'b',start:.13,duration:.2,pitch:62,velocity:100,channel:0}
 ];
 const off=quantizeNotes(raw,{bpm:120,grid:'off',swing:50,strength:100});
 assert.equal(off[0].start,.02);
 assert.equal(off[1].start,.13);
 const q100=quantizeNotes(raw,{bpm:120,grid:'1/16',swing:0,strength:100});
 assert.ok(Math.abs(q100[0].start-0)<1e-9);
 assert.ok(Math.abs(q100[1].start-.125)<1e-9);
 const q50=quantizeNotes(raw,{bpm:120,grid:'1/16',swing:0,strength:50});
 assert.ok(Math.abs(q50[0].start-.01)<1e-9);
 const swung=quantizeNotes(raw,{bpm:120,grid:'1/16',swing:100,strength:100});
 assert.ok(Math.abs(swung[0].start-0)<1e-9);
 assert.ok(Math.abs(swung[1].start-.1875)<1e-9);
 assert.equal(raw[0].start,.02);
});

test('midiFileMultiTrack exports valid SMF Type 1 with tempo conductor and named per-channel tracks',()=>{
 const notes=[
  {id:'b1',start:0,duration:.5,pitch:36,velocity:100,channel:0,instrument:{kind:'melodic',source:'device',track:1,preset:'FM Bass'}},
  {id:'d1',start:.25,duration:.1,pitch:38,velocity:115,channel:9,instrument:{kind:'drum',source:'device',track:4,preset:'909 Kit'}}
 ];
 const bytes=midiFileMultiTrack(notes,128);
 const v=new DataView(bytes.buffer);
 assert.equal(new TextDecoder().decode(bytes.slice(0,4)),'MThd');
 assert.equal(v.getUint16(8),1); // SMF Format 1
 assert.equal(v.getUint16(10),3); // 1 conductor + 2 channel tracks
 assert.equal(v.getUint16(12),480); // PPQ
 let offset=14,chunks=0;
 while(offset<bytes.length){
  assert.equal(new TextDecoder().decode(bytes.slice(offset,offset+4)),'MTrk');
  const len=v.getUint32(offset+4);
  const end=offset+8+len;
  assert.deepEqual(Array.from(bytes.slice(end-4,end)),[0,255,47,0]);
  offset=end;chunks++;
 }
 assert.equal(chunks,3);
 assert.equal(offset,bytes.length);
 const ascii=new TextDecoder('latin1').decode(bytes);
 assert.match(ascii,/FM1-Dock Tempo/);
 assert.match(ascii,/Track 1.*FM Bass/);
 assert.match(ascii,/Track 4.*909 Kit/);
});

test('exportChannelStems builds separate valid MIDI files per channel',()=>{
 const notes=[
  {id:'a',start:0,duration:.25,pitch:60,velocity:90,channel:0},
  {id:'b',start:.5,duration:.25,pitch:36,velocity:100,channel:9,instrument:{kind:'drum',source:'manual',preset:'808'}}
 ];
 const stems=exportChannelStems(notes,120);
 assert.equal(stems.length,2);
 assert.equal(stems[0].channelNumber,1);
 assert.equal(stems[1].channelNumber,10);
 assert.match(stems[0].filename,/\.mid$/);
 assert.equal(new TextDecoder().decode(stems[0].midi.slice(0,4)),'MThd');
 assert.equal(new TextDecoder().decode(stems[1].midi.slice(0,4)),'MThd');
});
