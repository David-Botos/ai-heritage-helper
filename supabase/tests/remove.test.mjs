import {PGlite} from '@electric-sql/pglite';import fs from 'fs';
// Removing a photo: who may, what goes with it, what stays, and that one undo brings back exactly what was there.
const M=new URL('../migrations/',import.meta.url),db=new PGlite();
await db.exec(/await db\.exec\(`(create role anon[\s\S]*?)`\);/.exec(fs.readFileSync(new URL('photos.test.mjs',import.meta.url),'utf8'))[1]);
for(const f of fs.readdirSync(M).sort())await db.exec(fs.readFileSync(new URL(f,M),'utf8'));
const U=n=>`00000000-0000-4000-8000-0000000000${n}`,O=U(11),E=U(12),V=U(13),E2=U(14),X=U(19),A=U(31),B=U(32),P=U(34),C=U(61);
await db.exec(`insert into auth.users values('${O}','o@x',now()),('${E}','e@x',now()),('${V}','v@x',now()),('${E2}','f@x',now()),('${X}','x@x',now());insert into people(id,display_name,living_status) values('${A}','Ana Reed','living'),('${B}','Ben Oak','living'),('${P}','Olive Oak','living');
insert into members values('${O}','owner','${P}'),('${E}','editor','${B}'),('${V}','viewer',null),('${E2}','editor',null);insert into documents(id,kind,title,citation,originality,independence_group,rights,uploaded_by) values('${C}','census','Census','c','o','g','r','${E}');insert into document_files(document_id,page,bucket,object_path,mime,sha256) values('${C}',1,'originals','c/1.jpg','image/jpeg',repeat('a',64));insert into claims values('${U(51)}','x','probable');`);
let pass=0,fail=0;const ok=(n,c,x)=>{c?pass++:(fail++,console.log('FAIL',n,JSON.stringify(x)))};
const as=async(uid,q,v=[],role='authenticated')=>{await db.exec(`reset role;select set_config('t.uid','${uid}',false);set role ${role}`);try{return (await db.query(q,v)).rows}catch(e){return e.code+' '+e.message}finally{await db.exec('reset role')}};
const call=async(uid,f,...v)=>{const r=await as(uid,`select ${f}(${v.map((_,i)=>'$'+(i+1)).join(',')}) r`,v.map(x=>x&&typeof x==='object'&&!Array.isArray(x)?JSON.stringify(x):x));return typeof r==='string'?r:r[0].r};
const bad=x=>typeof x==='string',FT=x=>/^FT002/.test(x),no=x=>/^42501/.test(x),n=async q=>(await db.query(`select count(*)::int n from ${q}`)).rows[0].n;
const T=['people','places','documents','document_files','document_people','helper_questions','claims','close_ties','claim_evidence'];
const snap=async()=>JSON.stringify((await db.query(T.map(t=>`select '${t}' t,(to_jsonb(x)-'created_at')::text j from ${t} x`).join(' union all ')+' order by 1,2')).rows);
const round=async(name,uid,run,check)=>{const a=await snap(),r=await run();ok(name,!bad(r)&&!!r.save&&await check(r),r);if(bad(r))return;const b=await snap(),u=await call(uid,'undo_change',r.save);ok(name+': undo',!bad(u)&&(await snap())===a,u);const p=await call(uid,'undo_change',u);ok(name+': put back',!bad(p)&&(await snap())===b,p);const z=await call(uid,'undo_change',u.constructor===Number?p:u);ok(name+': no third way',FT(z),z);return r};
const spot=(x,y=0.4)=>({x,y,w:0.1,h:0.1});let k=0;
const photo=async(pages=1,uid=E)=>{const r=await call(uid,'add_document','photo',null,null,null,null,false,null,null,[],false);for(let i=1;i<=pages;i++){const p=`${r.document}/${i}.jpg`;await db.query("insert into storage.objects values(1,'originals',$1)",[p]);const s=await call(uid,'add_page',r.document,i,p,'image/jpeg','a'.repeat(64),10,10,r.save);if(bad(s))throw new Error(s)}return r};
const face=(uid,d,page,x,who,o={})=>call(uid,'name_face',d,page,spot(x),who,o.person??null,o.name??null,o.near??null,o.rel??null,[],null,'living',null);
const portrait=async(p,d)=>{const f=`portraits/${p}/00000000-0000-4000-8000-${String(++k).padStart(12,'0')}.jpg`;await db.query("insert into storage.objects values(1,'derivatives',$1)",[f]);const r=await call(O,'choose_portrait',p,d,f);if(bad(r))throw new Error(r)};
const rm=(uid,d,page=1)=>call(uid,'remove_photo',d,page);

const one=await photo(),D=one.document;
await face(E,D,1,0.2,'person',{person:A});await face(E,D,1,0.5,'new',{name:'Pal',near:A,rel:'friend'});await face(E,D,1,0.8,'unknown');await call(E,'date_photo',D,1998,null,null,true,null,null,false,null);await portrait(A,D);
for(const u of [E2,V,X])ok('not theirs',no(await rm(u,D)));ok('nobody signed in',no(await as(E,`select remove_photo('${D}',1)`,[],'anon')));
ok('no page 9',FT(await rm(E,D,9)));ok('no such photo',FT(await rm(E,U(99))));ok('nulls',bad(await rm(E,D,null))&&bad(await rm(E,null)));ok('only photos',FT(await rm(E,C)));
await db.exec(`insert into claims values('${U(52)}','This photo was taken in Port','probable'),('${U(53)}','These photos are from 1998','probable');insert into claim_evidence(claim_id,document_id,stance,directness) values('${U(51)}','${D}','supports','direct'),('${U(52)}','${D}','supports','direct'),('${U(53)}','${D}','supports','direct'),('${U(53)}','${C}','supports','direct');insert into events(id,kind,claim_id) values('${U(71)}','birth','${U(51)}')`);const held=await rm(E,D);ok('not when a fact rests on it',FT(held)&&/rests on/.test(held),held);await db.exec(`delete from claim_evidence where claim_id='${U(51)}'`);
await call(E,'choose_faces',B,true);
const people=await n('people');
await round('the only picture',E,()=>rm(E,D),async r=>r.whole&&!await n(`documents where id='${D}'`)&&!await n(`document_files where document_id='${D}'`)&&!await n(`document_people where document_id='${D}'`)&&!await n(`helper_questions where document_id='${D}'`)&&!await n(`people where portrait_path is not null`)&&await n('people')===people&&await n('close_ties')===1&&!await n(`claims where id='${U(52)}'`)&&await n(`claim_evidence where claim_id='${U(53)}'`)===1&&await n(`claims where id='${U(51)}'`)===1);
ok('gone already',FT(await rm(E,D)));ok('the picture is kept for undo',await n(`storage.objects where name='${D}/1.jpg'`)===1);const u0=await call(E,'undo_change',one.save);ok('adding it can’t be undone now',FT(u0),u0);
const theirs=await photo(1,E2);await round('the owner may',O,()=>rm(O,theirs.document),async r=>r.whole);
{const x=await photo(1,E2),r=await rm(O,x.document);ok('whoever added it can’t undo the owner’s',no(await call(E2,'undo_change',r.save)))}

ok('inside',no(await as(E,`select private.in_use('${U(51)}')`)));
// One of several.
const two=await photo(3),W=two.document;await face(E,W,1,0.2,'person',{person:A});await face(E,W,2,0.3,'person',{person:B});await face(E,W,2,0.7,'unknown');await portrait(A,W);await portrait(B,W);
const print=JSON.stringify(Array.from({length:128},(_,i)=>i?0:1)),rem=await as(E,'select remember_face($1,$2,$3,true) r',[W,B,print]);ok('a face is known from it',rem[0]?.r===true,rem);
await round('one of three',E,()=>rm(E,W,2),async r=>!r.whole&&await n(`document_files where document_id='${W}'`)===2&&!await n(`document_people where document_id='${W}' and person_id='${B}'`)&&await n(`document_people where document_id='${W}' and person_id='${A}'`)===1&&!await n(`helper_questions where document_id='${W}' and page=2`)&&await n(`people where id='${A}' and portrait_path is not null`)===1&&await n(`people where id='${B}' and portrait_path is null`)===1&&await n(`documents where id='${W}' and title='Photo of Ana Reed'`)===1);
ok('that face is forgotten',await n('private.faceprints')===0);
ok('then the others',!bad(await rm(E,W,3))&&(await rm(E,W,1)).whole===true&&!await n(`documents where id='${W}'`));
// A name someone typed stays.
{const x=await photo(2);await db.query("update documents set title='Summer' where id=$1",[x.document]);await rm(E,x.document,1);ok('typed name',await n(`documents where id='${x.document}' and title='Summer'`)===1)}
console.log('pass',pass,'fail',fail);process.exitCode=fail?1:0;
