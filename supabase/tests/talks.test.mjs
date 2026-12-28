import {PGlite} from '@electric-sql/pglite';import fs from 'fs';
// Talks and recordings: who may add them, which files are taken, and undoing each exactly.
const M=new URL('../migrations/',import.meta.url),db=new PGlite();
await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;create schema auth;create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('t.uid',true),'')::uuid$$;grant usage on schema auth to authenticated,service_role;create schema storage;create table storage.buckets(id text,name text,public bool,file_size_limit bigint);create table storage.objects(id int,bucket_id text,name text);alter default privileges in schema public grant all on tables to anon,authenticated,service_role;alter default privileges in schema public grant execute on functions to anon,authenticated,service_role;grant usage on schema public to anon,authenticated,service_role;`);
for(const f of fs.readdirSync(M).sort())await db.exec(fs.readFileSync(new URL(f,M),'utf8'));
const U=n=>`00000000-0000-4000-8000-0000000000${n}`,O=U(11),E=U(12),V=U(13),E2=U(14),A=U(31),B=U(32),G=U(33),P=U(34),H=U(41),OLD=U(61);
await db.exec(`insert into auth.users values('${O}','o@x',now()),('${E}','e@x',now()),('${V}','v@x',now()),('${E2}','f@x',now());insert into people(id,display_name) values('${A}','Ana Reed'),('${B}','Ben Oak'),('${G}','Hazel Reed'),('${P}','Olive Oak');
insert into members values('${O}','owner','${P}'),('${E}','editor','${B}'),('${V}','viewer',null),('${E2}','editor',null);insert into places(id,name) values('${H}','Harbour, Maine');insert into documents(id,kind,title,citation,originality,independence_group,rights,review_status) values('${OLD}','census','1950 census','c','o','g','r','accepted');
insert into claims values('${U(51)}','x','probable');insert into events(id,kind,date_text,claim_id) values('${U(71)}','birth','1961','${U(51)}');insert into event_people values('${U(71)}','${A}','subject');`);
let pass=0,fail=0;const ok=(n,c,x)=>{c?pass++:(fail++,console.log('FAIL',n,JSON.stringify(x)))};
const as=async(uid,q,v=[])=>{await db.exec(`reset role;select set_config('t.uid','${uid}',false);set role authenticated`);try{return (await db.query(q,v)).rows}catch(e){return e.code+' '+e.message}finally{await db.exec('reset role')}};
const call=async(uid,f,...v)=>{const r=await as(uid,`select ${f}(${v.map((_,i)=>'$'+(i+1)).join(',')}) r`,v);return typeof r==='string'?r:r[0].r};
const one=async q=>(await db.query(q)).rows[0],bad=x=>typeof x==='string',FT=x=>/^FT002/.test(x),no=x=>/^42501/.test(x);
const T=['people','places','documents','document_files','document_people','helper_questions','claims'];
const snap=async()=>JSON.stringify((await db.query(T.map(t=>`select '${t}' t,(to_jsonb(x)-'created_at')::text j from ${t} x`).join(' union all ')+' order by 1,2')).rows);
const round=async(n,uid,run,check=async()=>true)=>{const a=await snap(),r=await run(),id=typeof r==='object'&&r?r.save:r;ok(n,!bad(r)&&!!id&&await check(r),r);if(bad(r)||!id)return r;const b=await snap(),u=await call(uid,'undo_change',id);ok(n+': undo',!bad(u)&&(await snap())===a,u);const p=await call(uid,'undo_change',u);ok(n+': put back',!bad(p)&&(await snap())===b,p);return r};
const talk=(uid,alone,people=[],other=null)=>call(uid,'add_talk',alone,people,other),SHA='a'.repeat(64);
const file=async(uid,doc,n,set,{mime='audio/mp4',name='Kitchen.m4a',path=`${doc}/${n}.m4a`,stored=true,sha=SHA}={})=>{if(stored)await db.query("insert into storage.objects values(1,'originals',$1)",[path]);return call(uid,'add_file',doc,path,mime,sha,name,set)};
for(const uid of [V,U(19)]){ok('viewer: no talk',no(await talk(uid,true)));ok('viewer: no file',no(await file(uid,OLD,9,null)))}
ok('nobody',FT(await talk(E,false)));ok('blank name',FT(await talk(E,false,[],'  ')));ok('long name',FT(await talk(E,false,[],'x'.repeat(121))));ok('stranger',bad(await talk(E,false,[U(99)])));ok('alone or not',bad(await talk(E,null)));
ok('nothing left behind',(await one('select count(*)::int n from change_sets')).n===0);
// The talk and its files are one save.
const t1=await round('talk',E,async()=>{const r=await talk(E,false,[A,G],'Aunt May');if(!bad(r)){await file(E,r.document,1,r.save);await file(E,r.document,2,r.save,{mime:'text/plain',name:'Notes.txt'})}return r},async r=>{const d=await one(`select * from documents where id='${r.document}'`),f=(await db.query(`select * from document_files where document_id='${r.document}' order by page`)).rows;return d.title==='A talk with Ana Reed and Hazel Reed and Aunt May'&&d.kind==='interview'&&d.to_read&&d.uploaded_by===E&&d.independence_group==='FAMILY-ANA'&&f.length===2&&f[1].page===2&&f[0].name==='Kitchen.m4a'&&(await one('select count(*)::int n from change_sets')).n===1});
const D=t1.document;
const s=await round('alone',E,()=>talk(E,true),async r=>{const d=await one(`select * from documents where id='${r.document}'`);return d.title==='Stories told by Ben Oak'&&d.independence_group==='FAMILY-BEN'&&(await one(`select person_id p from document_people where document_id='${r.document}'`)).p===B});
ok('not linked to anyone',(await one(`select title t from documents where id='${(await talk(E2,true)).document}'`)).t==='Stories told by Someone in the family');
// Files that aren't taken.
for(const [n,x] of [['not stored',{stored:false}],['picture',{mime:'image/heic'}],['no kind',{mime:null}],['odd kind',{mime:'audio/<b>'}],['bad sha',{sha:'x'}],['another folder',{path:`${OLD}/z.m4a`}]])ok(n,bad(await file(E,s.document,'bad'+n,s.save,x)));
ok('same file twice',/^23505/.test(await file(E,D,1,t1.save)));
// It only joins the save that made this document, by the same person, within the hour.
const sets=async()=>(await one('select max(id)::int n from change_sets')).n;let last=await sets();
ok('joins',(await file(E,s.document,'j',s.save))===s.save);
for(const [n,uid,doc,set] of [['someone else’s save',E2,s.document,s.save],['save of another document',E,s.document,t1.save],['no save',E,s.document,null]]){const r=await file(uid,doc,n,set);ok(n+' is its own',r>last,r);last=r}
await db.exec(`update change_sets set made_at=now()-interval '2 hours' where id=${s.save}`);ok('an hour later is its own',(await file(E,s.document,'late',s.save))>last);
await round('file on an old one',E,()=>file(E,OLD,1,null),async()=>{const d=await one(`select * from documents where id='${OLD}'`);return d.to_read&&d.uploaded_by===E});
await db.exec('set role anon');let r='ran';try{await db.query("select add_talk(true,'{}',null)")}catch(e){r=e.code}await db.exec('reset role');ok('strangers',r==='42501',r);
console.log('pass',pass,'fail',fail);process.exitCode=fail?1:0;
