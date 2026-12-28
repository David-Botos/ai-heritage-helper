import {PGlite} from '@electric-sql/pglite';import fs from 'fs';
// Recognising people: who can say yes, that nothing can be read back, that deleting deletes, and that children are left out.
const M=new URL('../migrations/',import.meta.url),db=new PGlite();
const setup=fs.readFileSync(new URL('photos.test.mjs',import.meta.url),'utf8');
await db.exec(/await db\.exec\(`(create role anon[\s\S]*?)`\);/.exec(setup)[1]);
for(const f of fs.readdirSync(M).sort())await db.exec(fs.readFileSync(new URL(f,M),'utf8'));
const U=n=>`00000000-0000-4000-8000-0000000000${n}`,O=U(11),E=U(12),V=U(13),X=U(19),A=U(31),B=U(32),G=U(33),P=U(34),K=U(35),D=U(41),D2=U(42),OLD=U(43),N=U(44);
await db.exec(`insert into auth.users values('${O}','o@x',now()),('${E}','e@x',now()),('${V}','v@x',now()),('${X}','x@x',now());
insert into people(id,display_name,living_status) values('${A}','Ana Reed','living'),('${B}','Ben Oak','living'),('${G}','Ivy Reed','deceased'),('${P}','Olive Oak','living'),('${K}','Kit Oak','living');
insert into members values('${O}','owner','${P}'),('${E}','editor','${B}'),('${V}','viewer','${K}');
insert into claims values('${U(51)}','x','probable');insert into events(id,kind,date_text,date_from,date_to,claim_id) values('${U(71)}','birth','1961','1961-01-01','1961-12-31','${U(51)}'),('${U(72)}','birth','2015','2015-01-01','2015-12-31','${U(51)}');
insert into event_people values('${U(71)}','${B}','subject'),('${U(72)}','${K}','subject');`);
for(const [d,when,kind] of [[D,'2010-06-01','photo'],[D2,'2020-01-01','photo'],[OLD,'1970-01-01','photo'],[N,null,'photo']])await db.query(`insert into documents(id,kind,title,citation,originality,independence_group,rights,date_from,date_text) values($1,$2,'t','c','o','g','r',$3,$4)`,[d,kind,when,when]);
const file={};for(const d of [D,D2,OLD,N])file[d]=(await db.query(`insert into document_files(document_id,page,bucket,object_path,mime,sha256) values($1,1,'originals',$2,'image/jpeg',repeat('a',64)) returning id`,[d,d+'/1.jpg'])).rows[0].id;
const mark=(d,p,x=0.5)=>db.query(`insert into document_people(document_id,person_id,role,file_id,region) values($1,$2,'subject',$3,$4)`,[d,p,file[d],JSON.stringify({x,y:0.5})]);
await mark(D,B);await mark(D2,B);await mark(OLD,B);await mark(N,B);await mark(D,A,0.2);
let pass=0,fail=0;const ok=(n,c,x)=>{c?pass++:(fail++,console.log('FAIL',n,JSON.stringify(x)))};
const as=async(uid,q,v=[],role='authenticated')=>{await db.exec(`reset role;select set_config('t.uid','${uid}',false);set role ${role}`);try{return (await db.query(q,v)).rows}catch(e){return e.code+' '+e.message}finally{await db.exec('reset role')}};
const call=async(uid,f,...v)=>{const r=await as(uid,`select ${f}(${v.map((_,i)=>'$'+(i+1)).join(',')}) r`,v.map(x=>x&&typeof x==='object'?JSON.stringify(x):x));return typeof r==='string'?r:r[0].r};
const bad=x=>typeof x==='string'&&x!=='',no=x=>/^42501/.test(x),n=async(w='true')=>(await db.query(`select count(*)::int n from private.faceprints where ${w}`)).rows[0].n;
// Faces: mostly along one direction, with a little of another.
const unit=v=>{const l=Math.hypot(...v);return v.map(x=>x/l)},face=(i,mix=0,j=127)=>unit(Array.from({length:128},(_,k)=>k===i?1:k===j?mix:0)),like=(uid,faces,doc=N,year=null)=>as(uid,'select * from who_looks_like($1,$2,$3)',[doc,JSON.stringify(faces),year]);
// Who may say yes.
ok('for yourself',(await call(E,'face_choice',B)).may==='self');ok('for someone without the app',(await call(O,'face_choice',A)).may==='for them');
ok('not for someone with it',(await call(O,'face_choice',B)).may===null&&no(await call(O,'choose_faces',B,true)));ok('nor another member',(await call(E,'face_choice',A)).may===null&&no(await call(E,'choose_faces',A,true)));
ok('never a child',(await call(V,'face_choice',K)).may===null&&no(await call(V,'choose_faces',K,true)));ok('nor someone who died',(await call(O,'face_choice',G)).may===null&&no(await call(O,'choose_faces',G,true)));
ok('strangers',no(await call(X,'face_choice',B))&&no(await call(X,'choose_faces',B,true))&&no(await like(X,[face(1)])));ok('viewers can’t ask',no(await like(V,[face(1)])));ok('yes or no',bad(await call(E,'choose_faces',B,null)));
ok('nothing without a yes',(await call(E,'remember_face',D,B,face(1),true))===false&&(await n())===0&&(await as(E,'select * from known_faces()')).length===0);
ok('yes',!bad(await call(E,'choose_faces',B,true))&&!bad(await call(E,'choose_faces',B,true)));ok('and for Ana',!bad(await call(O,'choose_faces',A,true)));
// What’s kept.
ok('learns',(await call(E,'remember_face',D,B,face(1),false))===true&&(await n())===1);ok('again, once',(await call(E,'remember_face',D,B,face(1),false))===true&&(await n())===1);
ok('not a face',bad(await call(E,'remember_face',D,B,[1,2],true))&&bad(await call(E,'remember_face',D,B,Array(128).fill(1),true))&&bad(await call(E,'remember_face',D,B,null,true)));
ok('not a childhood photo, whatever anyone says',(await call(E,'remember_face',OLD,B,face(1),true))===false&&(await n())===1);
ok('no date: only if a person says so',(await call(E,'remember_face',N,B,face(1),false))===false&&(await call(E,'remember_face',N,B,face(1),true))===true);
ok('only where they’re marked',(await call(O,'remember_face',D2,A,face(2),true))===false);ok('viewers don’t teach others',no(await call(V,'remember_face',D,A,face(2),true)));
ok('Ana too',(await call(O,'remember_face',D,A,face(2),true))===true);
ok('counted',(await call(E,'face_choice',B)).photos===2&&(await as(E,'select * from known_faces()')).length===2&&(await as(V,'select * from known_faces()')).length===0);
// Nobody can read them.
for(const [u,r] of [[O,'authenticated'],[E,'authenticated'],[O,'anon'],[O,'service_role']])for(const t of ['faceprints','face_yes'])ok(`${r} can’t read ${t}`,no(await as(u,`select * from private.${t}`,[],r)));
ok('not in the history',(await db.query(`select 1 from changes where table_name like 'face%' or after::text like '%print%'`)).rows.length===0);
for(const f of ['a_print(null)',`born('${B}')`,`speaks_for('${B}')`])ok('inside '+f,no(await as(E,'select private.'+f)));
// Who it looks like. In a new photo nobody is marked in.
await db.exec(`delete from document_people where document_id='${N}'`);ok('taken off the photo, forgotten',(await n(`document_id='${N}'`))===0);
let g=await like(E,[face(9),face(1),null,face(2,0.9)]);ok('finds them',g.length===2&&g[0].face===1&&g[0].person_id===B&&g[0].sure&&g[1].face===3&&g[1].person_id===A,g);
g=await like(E,[face(1,2.2)]);ok('a weak likeness is only offered',g.length===1&&!g[0].sure,g);ok('a faint one isn’t',(await like(E,[face(1,3)])).length===0);
const both=unit(Array.from({length:128},(_,k)=>k===1?1:k===2?0.95:0));g=await like(E,[both]);ok('two people alike: not sure',g.length===1&&!g[0].sure,g);
g=await like(E,[face(1),face(1,0.2)]);ok('one person, one face',g.length===1&&g[0].face===0,g);ok('not someone already marked',(await like(E,[face(1)],D)).length===0);
ok('not when they were a child',(await like(E,[face(1)],N,1970)).length===0&&(await like(E,[face(1)],N,2015)).length===1);ok('nor before they were born',(await like(E,[face(1)],N,1950)).length===0);
ok('too many',bad(await like(E,Array(41).fill(face(1)))));ok('nonsense',bad(await like(E,{}))&&bad(await like(E,[[1]]))&&bad(await like(E,[face(1)],U(99))));
// What takes them away.
await call(E,'remember_face',D2,B,face(1,0.1),false);ok('two photos',(await n(`person_id='${B}'`))===2);
await db.query(`update document_people set role='x' where document_id=$1 and person_id=$2`,[D2,B]);ok('still there',(await n(`person_id='${B}'`))===2);
await call(E,'tag_person',D2,B,1,0.9,0.5);ok('the mark moved',(await n(`person_id='${B}'`))===1);
await call(E,'remember_face',D2,B,face(1,0.1),false);await call(E,'untag_person',D2,B);ok('not them',(await n(`person_id='${B}'`))===1);
const before=await n(`person_id='${B}'`);await db.exec(`update documents set uploaded_by='${E}' where id='${D}'`);ok('dated back to childhood',before===1&&!bad(await call(E,'date_photo',D,1970,null,null,false,null,null,false,null))&&(await n(`person_id='${B}'`))===0);
await db.exec(`update documents set date_from='2010-01-01' where id='${D}'`);await call(E,'remember_face',D,B,face(1),false);
// A few from each ten years.
for(let i=0;i<8;i++){const d=`00000000-0000-4000-8000-00000000010${i}`;await db.query(`insert into documents(id,kind,title,citation,originality,independence_group,rights,date_from) values($1,'photo','t','c','o','g','r','2012-01-01')`,[d]);file[d]=(await db.query(`insert into document_files(document_id,page,bucket,object_path,mime,sha256) values($1,1,'originals',$2,'image/jpeg',repeat('a',64)) returning id`,[d,d])).rows[0].id;await mark(d,B);await call(E,'remember_face',d,B,face(1,i/20),false)}
ok('five from their fifties, one from their forties',(await n(`person_id='${B}' and age/10=5`))===5&&(await n(`person_id='${B}'`))===6,await n(`person_id='${B}'`));
// Saying no.
ok('not for others to stop',no(await call(V,'choose_faces',B,false)));ok('stop',!bad(await call(E,'choose_faces',B,false))&&(await n(`person_id='${B}'`))===0&&(await n())===1);ok('and it’s off',(await like(E,[face(1)])).length===0&&(await call(E,'remember_face',D,B,face(1),true))===false);
ok('the owner can stop it for anyone',!bad(await call(E,'choose_faces',B,true))&&(await call(O,'face_choice',B)).stop&&!bad(await call(O,'choose_faces',B,false)));
ok('a birthday that shows they’re a child',!bad(await call(O,'save_life_event',A,'birth',2015,null,null,false,null,null,null,'{}'))&&(await n())===0&&(await as(O,'select * from known_faces()')).length===0);
const undo=await db.query(`select max(id)::int i from change_sets`);ok('undo still works',!bad(await call(O,'undo_change',undo.rows[0].i)));
console.log('pass',pass,'fail',fail);process.exitCode=fail?1:0;
