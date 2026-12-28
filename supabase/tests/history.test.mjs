import {PGlite} from '@electric-sql/pglite';import fs from 'fs';
// History and undo: runs every migration in a throwaway database, then changes things as a viewer, an editor and an owner.
const M=new URL('../migrations/',import.meta.url),db=new PGlite();
await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;create schema auth;create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('t.uid',true),'')::uuid$$;grant usage on schema auth to authenticated,service_role;create schema storage;create table storage.buckets(id text,name text,public bool,file_size_limit bigint);create table storage.objects(id int,bucket_id text,name text);alter default privileges in schema public grant all on tables to anon,authenticated,service_role;alter default privileges in schema public grant execute on functions to anon,authenticated,service_role;grant usage on schema public to anon,authenticated,service_role;`);
for(const f of fs.readdirSync(M).sort())await db.exec(fs.readFileSync(new URL(f,M),'utf8'));
const U=n=>`00000000-0000-4000-8000-0000000000${n}`,O=U(11),E=U(12),V=U(13),E2=U(14),X=U(15),D=U(21),D2=U(22),A=U(31),B=U(32);
await db.exec(`insert into auth.users values('${O}','o@x',now()),('${E}','e@x',now()),('${V}','v@x',now()),('${E2}','e2@x',now()),('${X}','x@x',now());
insert into people(id,display_name) values('${A}','Ana'),('${B}','Ben');insert into members values('${O}','owner','${A}'),('${E}','editor','${B}'),('${V}','viewer',null),('${E2}','editor',null);
insert into documents(id,kind,title,citation,originality,independence_group,rights) values('${D}','photo','Beach','c','o','g','r'),('${D2}','photo','Other','c','o','g','r');`);
let pass=0,fail=0;const ok=(n,c,x)=>{c?pass++:(fail++,console.log('FAIL',n,JSON.stringify(x)))};
const as=async(uid,q,v=[],role='authenticated')=>{await db.exec(`reset role;select set_config('t.uid','${uid}',false);set role ${role}`);try{return (await db.query(q,v)).rows}catch(e){return e.code+' '+e.message}finally{await db.exec('reset role')}};
const call=async(uid,f,...v)=>{const r=await as(uid,`select ${f}(${v.map((_,i)=>'$'+(i+1)).join(',')}) r`,v);return typeof r==='string'?r:r[0].r};
const one=async q=>(await db.query(q)).rows[0],undo=(uid,s)=>call(uid,'undo_change',s),no=x=>typeof x==='string';
// Nobody writes to the tables directly.
for(const uid of [O,E]){for(const q of [`update documents set title='x'`,`delete from parent_child`,`delete from people`,`insert into people(display_name) values('x')`,`update people set bio_md='x'`,`insert into document_files(document_id,bucket,object_path,mime,sha256) values('${D}','originals','x','image/png','x')`,`insert into change_sets(note) values('abc')`,`update change_sets set undone_by=null`,`delete from changes`,`truncate claims`])ok('direct '+q,/^42501/.test(await as(uid,q)),uid)}
// Who may call what.
for(const [w,uid] of [['viewer',V],['stranger',X]]){ok(w+' review',/^42501/.test(await call(uid,'review_document',D,'accepted','')));ok(w+' undo',/^42501/.test(await undo(uid,1)));ok(w+' makers',(await as(uid,'select * from change_makers()')).length===0)}
for(const f of [`review_document('${D}','accepted','')`,`choose_portrait('${A}','${D}','x')`,`undo_change(1)`,`change_makers()`])ok('anon '+f,/^42501/.test(await as('',`select ${f}`,[],'anon')));
// Review, undo, put back, undo again.
const r1=await call(E,'review_document',D,'accepted',' yes ');ok('review',!no(r1),r1);ok('same again is nothing',(await call(E,'review_document',D,'accepted','yes'))===null);ok('bad status',no(await call(E,'review_document',D,'maybe','')));
const doc=()=>one(`select review_status s,review_note n,title from documents where id='${D}'`);ok('reviewed',(await doc()).s==='accepted'&&(await doc()).n==='yes');
const rec=await one(`select s.*,c.before,c.after from change_sets s join changes c on c.set_id=s.id where s.id=${r1}`);ok('recorded',rec.made_by===E&&rec.made_with==='app'&&rec.before.review_status==='lead'&&rec.after.review_status==='accepted'&&rec.note==='Marked “Beach” as ours',rec);
ok('other editor can’t undo',/^42501/.test(await undo(E2,r1)));
const u1=await undo(E,r1);ok('undo',!no(u1)&&(await doc()).s==='lead'&&(await doc()).n===null,u1);ok('undo twice',/^FT002/.test(await undo(E,r1)));
const p1=await undo(E,u1);ok('put back',!no(p1)&&(await doc()).s==='accepted',p1);ok('put back note',(await one(`select note from change_sets where id=${p1}`)).note==='Put back: Marked “Beach” as ours');ok('undo a put back',/^FT002/.test(await undo(E,p1)));
ok('undo again',!no(await undo(O,r1))&&(await doc()).s==='lead');
// A later change blocks undo, until it is undone itself. Other columns don't matter.
const r2=await call(E,'review_document',D,'accepted','a'),r3=await call(O,'review_document',D,'rejected','b');const block=await undo(E,r2);ok('blocked by later',/^FT002.*“Marked “Beach” as not ours”/.test(block)&&(await doc()).s==='rejected',block);
ok('unblocked',!no(await undo(O,r3))&&!no(await undo(E,r2))&&(await doc()).s==='lead');
const r4=await call(E,'review_document',D,'accepted','a');await db.exec(`update documents set title='Beach 2' where id='${D}'`);ok('newer title kept',!no(await undo(E,r4))&&(await doc()).title==='Beach 2'&&(await doc()).s==='lead');
// Portraits.
const pic=n=>`portraits/${A}/${U(n)}.jpg`;await db.exec(`insert into storage.objects values(1,'derivatives','${pic(41)}'),(2,'derivatives','${pic(42)}'),(3,'originals','${D}/a.jpg'),(4,'originals','${D}/b.jpg'),(5,'originals','${D2}/c.jpg'),(6,'originals','${D}/d.jpg')`);
const face=async()=>(await one(`select portrait_path p from people where id='${A}'`)).p;
ok('not stored',no(await call(E,'choose_portrait',A,D,pic(49))));ok('someone else’s',no(await call(E,'choose_portrait',B,D,pic(41))));ok('null path',no(await call(E,'choose_portrait',A,D,null)));
const f1=await call(E,'choose_portrait',A,D,pic(41)),f2=await call(E,'choose_portrait',A,D,pic(42));ok('second face',(await face())===pic(42));ok('face undo',!no(await undo(E,f2))&&(await face())===pic(41));ok('first face undo',!no(await undo(E,f1))&&(await face())===null);
// Pages chosen together are one save.
const sha='a'.repeat(64),page=(uid,d,n,name,set=null)=>call(uid,'add_page',d,n,`${d}/${name}.jpg`,'image/jpeg',sha,10,10,set),pages=async()=>(await one(`select count(*)::int n from document_files`)).n;
const g1=await page(E,D,1,'a');ok('page',!no(g1),g1);ok('same save',(await page(E,D,2,'b',g1))===g1);ok('page taken',/^23505/.test(await page(E,D,2,'d',g1)));ok('other document',no(await page(E,D2,1,'c',g1)));ok('other person',no(await page(E2,D,3,'d',g1)));ok('page not stored',no(await page(E,D,3,'zz')));ok('wrong folder',no(await call(E,'add_page',D,3,`${D2}/c.jpg`,'image/jpeg',sha,1,1,null)));ok('null sizes',no(await call(E,'add_page',D,3,`${D}/d.jpg`,'image/jpeg',sha,null,null,null)));
ok('recorded once',(await one(`select count(*)::int n from changes where table_name='document_files'`)).n===2);
const gu=await undo(E,g1);ok('pages gone',!no(gu)&&(await pages())===0);ok('pages back',!no(await undo(E,gu))&&(await pages())===2);ok('back once',(await one(`select count(*)::int n from changes where table_name='document_files' and action='add'`)).n===4);
// A picture sent with a key is recorded by the database.
const sent=await as('',`insert into document_files(document_id,page,bucket,object_path,mime,sha256) values('${D2}',1,'originals','q','image/jpeg','x'),('${D2}',2,'originals','q2','image/jpeg','x') returning id`,[],'service_role');ok('key picture',sent.length===2,sent);
const ks=await one(`select s.id,s.made_with,s.note,count(*)::int n from change_sets s join changes c on c.set_id=s.id where note like 'Added pictures%' group by s.id`);ok('key picture recorded',ks?.n===2&&ks.made_with==='claude',ks);ok('editor can’t undo Claude',/^42501/.test(await undo(E,ks.id)));ok('owner can',!no(await undo(O,ks.id))&&(await pages())===2);
// A whole save by Claude: undone together, put back exactly, and never at the cost of later work.
const K=(await db.query(`insert into upload_keys(name,key_hash,created_by,can_edit_data) values('k',repeat('b',64),'${O}',true) returning id`)).rows[0].id;
const claude=async c=>{const r=await as('',`select save_family_changes($1,'by Claude',$2,false) r`,[K,JSON.stringify(c)],'service_role');return no(r)?r:r[0].r};
const s=await claude([{add:'people',as:'c',row:{display_name:'Carl',bio_md:'one'}},{add:'claims',as:'cl',row:{statement:'s',grade:'proven'}},{add:'documents',as:'d',row:{kind:'other',title:'T',citation:'c',originality:'o',independence_group:'g',rights:'r',transcript:'find me',date_from:'1900-01-02'}},{add:'claim_evidence',row:{claim_id:'$cl',document_id:'$d',stance:'supports',directness:'direct'}},{add:'parent_child',row:{parent_id:A,child_id:'$c',claim_id:'$cl'}},{add:'places',as:'p',row:{name:'P',lat:1.234567,lng:-93.1,precision:'town'}},{add:'events',as:'e',row:{kind:'birth',claim_id:'$cl',place_id:'$p'}},{add:'event_people',row:{event_id:'$e',person_id:'$c',role:'subject'}},{add:'research_log',row:{question:'q',outcome:'o'}},{edit:'people',key:{id:B},set:{bio_md:'about Ben'}}]);
ok('claude saves',!!s.saved,s);const snap=async()=>JSON.stringify((await db.query(`select 'p' t,to_jsonb(x) j from people x union all select 'd',to_jsonb(x) from documents x union all select 'c',to_jsonb(x) from claims x union all select 'e',to_jsonb(x) from events x union all select 'l',to_jsonb(x) from places x union all select 'pc',to_jsonb(x) from parent_child x union all select 'ep',to_jsonb(x) from event_people x union all select 'ce',to_jsonb(x) from claim_evidence x union all select 'r',to_jsonb(x) from research_log x order by 1,2`)).rows);
const full=await snap(),cu=await undo(O,s.saved);ok('claude undone',!no(cu)&&!(await one(`select 1 from people where display_name='Carl'`))&&(await one(`select bio_md b from people where id='${B}'`)).b===null&&(await one('select count(*)::int n from events')).n===0,cu);
const cp=await undo(O,cu);ok('put back exactly',!no(cp)&&(await snap())===full,cp);ok('searchable again',!!(await one(`select 1 from documents where search @@ to_tsquery('simple','find')`)));
const nm=await claude([{add:'person_names',row:{person_id:s.ids.c,kind:'nickname',as_written:'C'}}]);const kept=await undo(O,s.saved);ok('later name protected',/^FT002/.test(kept)&&(await one(`select count(*)::int n from person_names`)).n===1&&(await snap())===full,kept);
ok('after its name',!no(await undo(O,nm.saved))&&!no(await undo(O,s.saved)));
// Who sees what.
const all=(await one('select count(*)::int n from change_sets')).n,mine=(await one(`select count(*)::int n from change_sets where made_by='${E}'`)).n;
ok('owner sees all',(await as(O,'select * from change_sets')).length===all);ok('editor sees own',(await as(E,'select * from change_sets')).length===mine&&(await as(E,'select distinct set_id from changes')).length===mine,mine);ok('viewer sees none',(await as(V,'select * from change_sets')).length===0&&(await as(V,'select * from changes')).length===0);
const mk=await as(O,'select * from change_makers()');ok('makers',mk.find(m=>m.user_id===E)?.name==='Ben'&&mk.find(m=>m.user_id===V)?.name==='v@x',mk);ok('makers editor',(await as(E,'select * from change_makers()')).length===0);
await db.exec(`update members set role='viewer' where user_id='${E}'`);ok('no longer an editor',/^42501/.test(await undo(E,p1))&&(await as(E,'select * from change_sets')).length===0);
console.log('pass',pass,'fail',fail);process.exitCode=fail?1:0;
