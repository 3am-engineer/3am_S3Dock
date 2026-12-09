// Development-only UI harness. Not an input to the production Vite build.
import workspaceFixture from './fixtures/workspace.3am?raw';
import { emit } from '@tauri-apps/api/event';
import { mockIPC, mockWindows } from '@tauri-apps/api/mocks';
if (!import.meta.env.DEV) throw new Error('Test harness is development only.');
(window as any).isTauri = true;
const make = (name: string, folder = false, size = 125000) => ({ name, key: name + (folder?'/':''), relativePath:name, isFolder:folder, size:folder?0:size, modified:'2026-11-24T10:00:00Z',storageClass:'STANDARD',etag:'fixture' });
const local = [make('Campaign assets',true),make('Product footage',true),make('Brand guidelines.pdf',false,1402340),make('Gameplay preview.mp4',false,126680000),make('Launch checklist.md'),make('Product catalogue.xlsx'),make('Website source.zip'),make('ambient-track.mp3'),make('config.json')];
const remote = [make('Documents',true),make('Gameplay',true),make('Images',true),make('Brand guidelines.pdf',false,1402340),make('Free Bet Blackjack - Gameplay: Free Double.mp4',false,126680000),make('hero-banner.webp'),make('metadata.json'),make('release-notes.md'),make('campaign-data.csv')];
let secondaryAttempts = 0;
let localCounter = 0;
(window as any).__calls = [];
mockIPC(async (cmd, a: any = {}) => {
  (window as any).__calls.push({cmd,args:a});
  if(cmd==='fetch_workspace_config') { if(a.bearerToken !== 'qa-token') throw new Error('Configuration API returned HTTP 401. Check the access token.'); return workspaceFixture; }
  if(cmd==='connect_workspace_entry') { if(a.config.region==='us-west-2' && secondaryAttempts++===0) throw new Error('Could not access a configured bucket. Check its name, region, and credentials.'); return {id:'workspace-'+a.config.region,buckets:a.buckets}; }
  if(cmd==='connect')return { id:'qa',buckets:['explorer-qa','archive-qa'] };
  if(cmd==='choose_local_folder') { localCounter++; return {id:'local-qa-'+localCounter,name:'Local folder '+localCounter,path:'/Users/test/Local folder '+localCounter}; }
  if(cmd==='list_local_entries')return a.relative ? [ {...make('Nested file.txt'),relativePath:`${a.relative}/Nested file.txt`} ] : local;
  if(cmd==='list_objects') { if((window as any).__paginate && !a.prefix) return {objects:a.token?remote:remote.slice(0,2),nextToken:a.token?null:'page-2'}; return {objects:a.prefix ? [{...make('Nested clip.mp4'),key:a.prefix+'Nested clip.mp4'}] : remote,nextToken:null}; }
  if(cmd==='object_details')return {size:126680000,contentType:a.key.endsWith('.pdf')?'application/pdf':'video/mp4',etag:'fixture',modified:'2026-11-24',storageClass:'STANDARD',metadata:{}};
  if(cmd==='object_versions')return [];
  if(cmd==='prepare_delete')return {id:'delete-qa',objectCount:a.selected.some((x:any)=>x.isFolder)?12:a.selected.length,fileCount:a.selected.some((x:any)=>x.isFolder)?10:a.selected.length,folderCount:a.selected.filter((x:any)=>x.isFolder).length};
  if(cmd==='execute_delete')return {deleted:12,failed:[]};
  if(cmd==='remote_preview'||cmd==='local_preview') {
    const name=a.key||a.relative;
    if(name.endsWith('.pdf')) { const bytes = new Uint8Array(await (await fetch('/tests/fixtures/preview.pdf')).arrayBuffer()); let text='';for(const b of bytes)text+=String.fromCharCode(b);return {kind:'pdf',url:'data:application/pdf;base64,'+btoa(text),local:false}; }
    if(name.endsWith('.mp4'))return {kind:'video',url:'/tests/fixtures/preview.mp4',local:false};
    throw new Error('No inline preview for this fixture.');
  }
  if(cmd==='export_workspace') { (window as any).__lastExport = a; return '/tmp/QA-workspace.3am'; }
  if(cmd==='prepare_local_copy')return {id:'plan',fileCount:a.selected.length,folderCount:0,totalBytes:120000,skipped:0,destination:'/Users/test/Local folder 2'};
  if(cmd==='prepare_remote_copy') { (window as any).__lastCopy = a; return {id:'plan',fileCount:a.selected.length,folderCount:0,totalBytes:120000,skipped:0,destination:`s3://${a.destination.bucket}/${a.destination.prefix}`}; }
  if(cmd==='prepare_local_upload'||cmd==='prepare_remote_download')return {id:'plan',fileCount:a.selected.length,folderCount:0,totalBytes:120000,skipped:0,destination:cmd==='prepare_local_upload'?`s3://${a.bucket}/${a.prefix}`:`/Users/test/Launch assets/${a.relative}`};
  if(cmd==='execute_local_upload'||cmd==='execute_remote_download'||cmd==='execute_remote_copy'||cmd==='execute_local_copy') {
    for(let step=0;step<=10;step++) {
      const transfer={id:'qa-transfer-'+cmd,name:'Brand guidelines.pdf',key:'Brand guidelines.pdf',direction:(cmd==='execute_remote_copy'||cmd==='execute_local_copy')?'copy':cmd==='execute_local_upload'?'upload':'download',bytes:step*12000,total:120000,status:step===10?'completed':'active'};
      await emit('copy-transfer',{planId:a.planId,transfer});
      await emit('transfer',transfer);
      await new Promise(resolve=>setTimeout(resolve,100));
    }
    return {copied:1,skipped:0,failed:[]};
  }
  return null;
},{shouldMockEvents:true});
mockWindows('main');
await import('../src/main');
