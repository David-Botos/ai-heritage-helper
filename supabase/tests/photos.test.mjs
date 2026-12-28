import {PGlite} from '@electric-sql/pglite';import fs from 'fs';
// Photos, memories and the research helper: who may do what, what gets asked, and undoing each of them exactly.
const M=new URL('../migrations/',import.meta.url),db=new PGlite();
await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;create schema auth;create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('t.uid',true),'')::uuid$$;grant usage on schema auth to authenticated,service_role;create schema storage;create table storage.buckets(id text,name text,public bool,file_size_limit bigint);create table storage.objects(id int,bucket_id text,name text);alter default privileges in schema public grant all on tables to anon,authenticated,service_role;alter default privileges in schema public grant execute on functions to anon,authenticated,service_role;grant usage on schema public to anon,authenticated,service_role;`);
for(const f of fs.readdirSync(M).sort())await db.exec(fs.readFileSync(new URL(f,M),'utf8'));
const U=n=>`00000000-0000-4000-8000-0000000000${n}`,O=U(11),E=U(12),V=U(13),E2=U(14),A=U(31),B=U(32),G=U(33),P=U(34),H=U(41),OLD=U(61);
await db.exec(`insert into auth.users values('${O}','o@x',now()),('${E}','e@x',now()),('${V}','v@x',now()),('${E2}','f@x',now());insert into people(id,display_name) values('${A}','Ana Reed'),('${B}','Ben Oak'),('${G}','Rose Reed'),('${P}','Olive Oak');
insert into members values('${O}','owner','${P}'),('${E}','editor','${B}'),('${V}','viewer',null),('${E2}','editor',null);insert into places(id,name) values('${H}','Harbour, Maine');insert into documents(id,kind,title,citation,originality,independence_group,rights,review_status) values('${OLD}','census','1950 census','c','o','g','r','accepted');
insert into claims values('${U(51)}','x','probable');insert into events(id,kind,date_text,claim_id) values('${U(71)}','birth','1961','${U(51)}');insert into event_people values('${U(71)}','${A}','subject');`);
let pass=0,fail=0;const ok=(n,c,x)=>{c?pass++:(fail++,console.log('FAIL',n,JSON.stringify(x)))};
const as=async(uid,q,v=[])=>{await db.exec(`reset role;select set_config('t.uid','${uid}',false);set role authenticated`);try{return (await db.query(q,v)).rows}catch(e){return e.code+' '+e.message}finally{await db.exec('reset role')}};
const call=async(uid,f,...v)=>{const r=await as(uid,`select ${f}(${v.map((_,i)=>'$'+(i+1)).join(',')}) r`,v);return typeof r==='string'?r:r[0].r};
const one=async q=>(await db.query(q)).rows[0],bad=x=>typeof x==='string',FT=x=>/^FT002/.test(x),no=x=>/^42501/.test(x);
const T=['people','places','documents','document_files','document_people','helper_questions','claims'];
const snap=async()=>JSON.stringify((await db.query(T.map(t=>`select '${t}' t,(to_jsonb(x)-'created_at')::text j from ${t} x`).join(' union all ')+' order by 1,2')).rows);
const round=async(n,uid,run,check=async()=>true)=>{const a=await snap(),r=await run(),id=typeof r==='object'&&r?r.save:r;ok(n,!bad(r)&&!!id&&await check(r),r);if(bad(r)||!id)return r;const b=await snap(),u=await call(uid,'undo_change',id);ok(n+': undo',!bad(u)&&(await snap())===a,u);const p=await call(uid,'undo_change',u);ok(n+': put back',!bad(p)&&(await snap())===b,p);return r};
const add=(uid,{kind='photo',title=null,y=null,m=null,d=null,about=false,place=null,name=null,people=[],unsure=false}={})=>call(uid,'add_document',kind,title,y,m,d,about,place,name,people,unsure);
const sha='a'.repeat(64);const page=async(uid,doc,n,set,path=`${doc}/${n}.jpg`)=>{await db.query("insert into storage.objects values(1,'originals',$1)",[path]);return call(uid,'add_page',doc,n,path,'image/jpeg',sha,10,10,set)};
const asks=async doc=>(await db.query('select question q,topic t from helper_questions where document_id=$1 order by created_at,sort,id',[doc])).rows;
for(const uid of [V,U(19)]){ok('no document',no(await add(uid)));ok('no memory',no(await call(uid,'add_memory',[A],'x',null)));ok('no tag',no(await call(uid,'tag_person',OLD,A,null,null,null)));ok('no untag',no(await call(uid,'untag_person',OLD,A)));ok('no questions seen',(await as(uid,'select * from open_questions()')).length===0)}
for(const f of [`private.ask_helper(1,null,null,'abcdef',null)`,`private.these_people('{}')`,`private.read_date(1,1,1,true)`])ok('inside '+f,no(await as(E,'select '+f)));
for(const t of ['insert into helper_questions(question) values($$abcdef$$)','update helper_questions set used=true','delete from helper_questions'])ok(t,no(await as(O,t)));
// Adding a photo, with its pages in the same save.
ok('bad kind',bad(await add(E,{kind:'interview'})));ok('stranger',bad(await add(E,{people:[U(99)]})));ok('31 June',FT(await add(E,{y:1990,m:6,d:31})));ok('no year',FT(await add(E,{m:6})));ok('future',FT(await add(E,{y:2190})));ok('long',FT(await add(E,{title:'x'.repeat(300)})));
ok('nothing left behind',(await one('select count(*)::int n from change_sets')).n===0);
const ph=await round('photo',E,async()=>{const r=await add(E,{y:1998,m:7,about:true,name:'Port, Bali',people:[A,G,A]});if(!bad(r)){await page(E,r.document,1,r.save);await page(E,r.document,2,r.save)}return r},async r=>{const d=await one(`select * from documents where id='${r.document}'`);return d.title==='Photo of Ana Reed and Rose Reed'&&d.date_text==='about July 1998'&&d.to_read&&d.uploaded_by===E&&d.review_status==='accepted'&&(await one(`select count(*)::int n from document_files where document_id='${r.document}'`)).n===2&&(await one(`select count(*)::int n from change_sets`)).n===1});
const D=ph.document;const q=await asks(D);ok('asks what’s missing',q.length===1&&q[0].t==='birth'&&/Rose Reed/.test(q[0].q),q);
ok('somebody else’s save',bad(await page(E2,D,3,ph.save)));ok('page of another document',bad(await page(E,OLD,1,ph.save)));
const un=await add(E,{unsure:true});const ud=await one(`select * from documents where id='${un.document}'`);ok('unsure',ud.review_status==='lead'&&ud.title==='Photo added by Ben Oak',ud);ok('asks when and where',/roughly when/.test((await asks(un.document))[0].q));
for(const [k,w] of [['letter',/Who wrote/],['obituary',/Which newspaper/],['certificate',/original/],['other',/What is it/]])ok(k,w.test((await asks((await add(E,{kind:k})).document))[0].q));
// A page on an older document queues it for reading.
await round('page on an old one',E,()=>page(E,OLD,1,null),async()=>{const d=await one(`select * from documents where id='${OLD}'`);return d.to_read&&d.uploaded_by===E});
// Who is in it.
ok('off the page',bad(await call(E,'tag_person',D,B,1,1.2,0.5)));ok('no such page',bad(await call(E,'tag_person',D,B,9,0.2,0.5)));
await round('tag a face',E,()=>call(E,'tag_person',D,B,1,0.25,0.5),async()=>{const t=await one(`select * from document_people where document_id='${D}' and person_id='${B}'`);return t.region.x===0.25&&t.file_id});ok('one birthday question',(await asks(D)).filter(x=>x.t==='birth').length===1);
await round('move a face',E2,()=>call(E2,'tag_person',D,B,2,0.5,0.5));ok('same spot',(await call(E,'tag_person',D,B,2,0.5,0.5))===null);ok('already named',(await call(E,'tag_person',D,B,null,null,null))===null);
await round('not them',E,()=>call(E,'untag_person',D,G),async()=>!(await one(`select 1 from document_people where document_id='${D}' and person_id='${G}'`)));ok('not there',(await call(E,'untag_person',D,G))===null);
// Swapping a picture for a better one.
{const put=async p=>db.query("insert into storage.objects values(1,'originals',$1)",[p]);const np=`${D}/better.jpg`;await put(np);await put(`${OLD}/x.jpg`);const swap=(uid,doc=D,n=2,p=np,m='image/png')=>call(uid,'replace_page',doc,n,p,m,'c'.repeat(64),20,30);
for(const u of [E2,V,U(19)])ok('not theirs to swap',no(await swap(u)));ok('no page 9',bad(await swap(E,D,9)));ok('not stored',bad(await swap(E,D,2,`${D}/none.jpg`)));ok('another document’s',bad(await swap(E,D,2,`${OLD}/x.jpg`)));ok('no pdf',bad(await swap(E,D,2,np,'application/pdf')));
ok('null',bad(await call(E,'replace_page',D,2,np,null,'c'.repeat(64),20,30)));
await round('swap',E,()=>swap(E),async()=>{const f=await one(`select * from document_files where document_id='${D}' and page=2`),t=await one(`select * from document_people where document_id='${D}' and person_id='${B}'`);return f.object_path===np&&f.width===20&&t&&t.region===null&&t.file_id===null});
ok('same again',FT(await swap(E)));await put(`${D}/owner.jpg`);ok('owner may',!bad(await swap(O,D,1,`${D}/owner.jpg`)))}
// Memories.
ok('about nobody',FT(await call(E,'add_memory',[],'x',null)));ok('empty',FT(await call(E,'add_memory',[A],'  ',null)));
await round('memory',E,()=>call(E,'add_memory',[A,B],' She always sang. ','Aunt May'),async()=>{const d=await one('select * from documents where memory_by is not null');return d.title==='A memory of Ana Reed and Ben Oak'&&d.transcript==='She always sang.'&&d.memory_by==='Aunt May'&&/written down by Ben Oak/.test(d.citation)&&d.to_read});
const mem=(await one('select id from documents where memory_by is not null')).id;ok('others can’t reword',no(await call(E2,'edit_memory',mem,'x','She always sang.')));ok('stale',FT(await call(E,'edit_memory',mem,'x','y')));await round('reword',E,()=>call(E,'edit_memory',mem,'She always sang hymns.','She always sang.'));ok('owner can',!bad(await call(O,'edit_memory',mem,'She sang hymns.','She always sang hymns.')));ok('only memories',bad(await call(O,'edit_memory',OLD,'x',null)));
// The helper.
const open=async uid=>(await as(uid,'select * from open_questions()')).filter(x=>x.document_id===D);await db.exec(`insert into helper_questions(document_id,question,asked_of,made_with,page) values('${D}','Is anything written on the back?','${E}','claude',2),('${D}','Who is on the left?','${E}','app',null)`);let mine=await open(E);ok('the thoughtful one first',mine[0].made_with==='claude'&&mine[0].page===2&&/left/.test(mine[1].question),mine);ok('asked of the uploader',mine.length===3&&(await open(E2)).length===0&&(await open(O)).length===0);
ok('not for others',no(await call(E2,'answer_question',mine[0].id,'unknown',null)));ok('blank answer',FT(await call(E,'answer_question',mine[0].id,'answered',' ')));
await round('answer',E,()=>call(E,'answer_question',mine[0].id,'answered','Ana, Bali'),async()=>{const h=await one(`select h.*,d.title,d.transcript,d.told_in_app from helper_questions h join documents d on d.id=h.answer_document_id where h.id='${mine[0].id}'`);return h.state==='answered'&&h.told_in_app&&/Ben Oak told us about “Photo of/.test(h.title)&&h.transcript==='Is anything written on the back?\nAna, Bali'&&(await one(`select count(*)::int n from document_people where document_id='${h.answer_document_id}'`)).n===2});
ok('once',FT(await call(O,'answer_question',mine[0].id,'unknown',null)));
await round('pass on',E,()=>call(E,'answer_question',mine[1].id,'passed',null),async()=>(await open(E)).length===1&&(await open(E2)).length===1&&(await open(O)).length===1);
await round('don’t know',E2,()=>call(E2,'answer_question',mine[1].id,'unknown',null),async()=>(await open(O)).length===0);
ok('birthday goes away',(await open(E)).length===1&&!bad(await call(E,'save_life_event',G,'birth',1930,null,null,true,null,null,null,'{}'))&&(await open(E)).length===0);
ok('upload held by its answers',FT(await call(E,'undo_change',ph.save)));
// Claude's side.
const K=(await one(`insert into upload_keys(name,key_hash,created_by,can_edit_data) values('k',repeat('b',64),'${O}',true) returning id`)).id;const save=c=>db.query('select save_family_changes($1,$2,$3,false) r',[K,'Read the queue',JSON.stringify(c)]).then(x=>x.rows[0].r,e=>e.message);
ok('claude asks and reads',!bad(await save([{edit:'documents',key:{id:D},set:{to_read:false,transcript:'x'}},{add:'helper_questions',row:{document_id:D,question:'Who is the man on the left?'}},{add:'helper_questions',row:{person_id:A,question:'Where did Ana go to school?'}},{edit:'helper_questions',key:{id:mine[0].id},set:{used:true}}])));
ok('goes to the uploader',(await open(E)).length===1&&(await open(O)).length===0);ok('or to anyone',(await as(O,'select * from open_questions()')).some(x=>x.person_id===A));
ok('portrait still closed',bad(await save([{edit:'document_people',key:{document_id:D,person_id:A},set:{region:{x:1}}}])));
// Going through a photo one face at a time.
{const T0=[...T];T.push('close_ties','parent_child','partnerships','events','event_people');
const up=await add(E,{}),F=up.document,S=up.save;await page(E,F,1,S);await db.exec(`insert into parent_child(parent_id,child_id,claim_id) values('${P}','${B}','${U(51)}')`);
const at=(x,y=0.4)=>({x,y,w:0.1,h:0.15}),face=(uid,spot,who,o={})=>call(uid,'name_face',o.doc??F,o.page??1,spot&&JSON.stringify(spot),who,o.person??null,o.name??null,o.near??null,o.rel??null,o.with??[],o.kind??null,o.living??'unknown',o.set??null);
const when=(uid,o={})=>call(uid,'date_photo',o.doc??F,o.y??null,o.m??null,o.d??null,o.about??false,o.person??null,o.age??null,o.unknown??false,o.set??null);
const title=async()=>(await one(`select title t from documents where id='${F}'`)).t,mine=async uid=>(await as(uid,'select * from open_questions()')).filter(x=>x.document_id===F);
const row=async x=>one(`select * from helper_questions where document_id='${F}' and topic='face' and (spot->>'x')::float8=${x}`),who=async n=>one(`select * from people where display_name='${n}'`),tie=async n=>one(`select c.*,k.statement from close_ties c join people p on p.id=c.person_id join claims k on k.id=c.claim_id where p.display_name='${n}'`);
for(const uid of [V,U(19)]){ok('viewer cannot name',no(await face(uid,at(0.2),'person',{person:A})));ok('viewer cannot date',no(await when(uid,{y:1990})))}
for(const [n,x] of [['off the page',await face(E,at(1.4),'person',{person:A})],['half a spot',await face(E,{x:0.2,y:0.2},'unknown')],['no spot',await face(E,null,'unknown')],['no page',await face(E,at(0.2),'unknown',{page:7})],['only photos',await face(E,at(0.2),'unknown',{doc:mem})],['nobody',await face(E,at(0.2),'person')],['stranger near',await face(E,at(0.2),'new',{name:'X',near:U(99),rel:'friend'})],['odd relation',await face(E,at(0.2),'new',{name:'X',near:A,rel:'boss'})],['date only photos',await when(E,{doc:mem,y:1990})]])ok(n,bad(x),x);
ok('new needs someone',FT(await face(E,at(0.2),'new',{name:'X',rel:'friend'})));ok('new needs a name',FT(await face(E,at(0.2),'new',{near:A,rel:'friend'})));
ok('two questions',(await asks(F)).map(x=>x.t).join()==='taken,',await asks(F));
await round('name a face',E,()=>face(E,at(0.2),'person',{person:A}),async()=>(await title())==='Photo of Ana Reed');
await round('a child',E,()=>face(E,at(0.4),'new',{name:'Tim Oak',near:B,rel:'child',living:'living'}),async r=>!!r.person&&!!(await one(`select 1 x from parent_child where parent_id='${B}' and child_id='${r.person}'`))&&(await title())==='Photo of Ana Reed and Tim Oak');
await round('a sibling',E,()=>face(E,at(0.5),'new',{name:'Sue Oak',near:B,rel:'sibling',with:[P]}),async r=>!!(await one(`select 1 x from parent_child where parent_id='${P}' and child_id='${r.person}'`))&&!(await tie('Sue Oak')));
await round('a friend',E,()=>face(E,at(0.6),'new',{name:'Dee Fern',near:A,rel:'honorary aunt or uncle'}),async()=>(await tie('Dee Fern')).statement==='Dee Fern is like an aunt or uncle to Ana Reed');
await round('family, unsure',E,()=>face(E,at(0.8),'new',{name:'Lou',near:B,rel:'family'}),async()=>/but nobody has said how yet/.test((await tie('Lou')).statement));
const lou=(await who('Lou')).id,dee=(await who('Dee Fern')).id;
await round('Lou has a child, still not placed',E,()=>call(E,'add_relative',lou,'child',null,'Kit','unknown',[],null,null),async()=>!!(await tie('Lou')));
await round('later placed: the same Lou',E,()=>call(E,'add_relative',P,'child',lou,null,null,[],null,null),async()=>!(await tie('Lou'))&&!!(await one(`select 1 x from document_people where person_id='${lou}' and document_id='${F}'`)));
await round('a friend who marries in stays a friend',E,()=>call(E,'add_relative',A,'partner',dee,null,null,[],'marriage',null),async()=>!!(await tie('Dee Fern')));
await round('skip a stranger',E,()=>face(E,at(0.1,0.8),'other'),async()=>(await row(0.1)).answer==='Not family');
await round('do not know',E,()=>face(E,at(0.9,0.8),'unknown'),async()=>!(await mine(E)).some(x=>x.topic==='face')&&(await mine(E2)).filter(x=>x.topic==='face').length===1);
ok('strangers are not asked about',(await mine(E2)).filter(x=>x.topic==='face').length===1);
await round('nor does the next',E2,()=>face(E2,at(0.9,0.8),'unknown'),async()=>!(await mine(E2)).some(x=>x.topic==='face')&&(await mine(O)).some(x=>x.topic==='face'));
await round('but someone does',O,()=>face(O,at(0.9,0.8),'person',{person:G}),async()=>!(await mine(O)).some(x=>x.topic==='face')&&(await row(0.9)).used);
await round('changed my mind',E,()=>face(E,at(0.2),'person',{person:B}),async()=>!(await one(`select 1 x from document_people where document_id='${F}' and person_id='${A}'`))&&!!(await one(`select 1 x from document_people where document_id='${F}' and person_id='${B}'`)));
await round('without a face',E,()=>face(E,null,'person',{person:A,page:null}),async()=>(await one(`select region r from document_people where document_id='${F}' and person_id='${A}'`)).r===null);
// When.
ok('bad date',FT(await when(E,{y:1990,m:2,d:31})));ok('no date',FT(await when(E)));ok('not in it',bad(await when(E,{person:P,age:4})));ok('odd age',FT(await when(E,{person:A,age:300})));ok('older than time',FT(await when(E,{person:A,age:120})));
await round('ask the family when',E,()=>when(E,{unknown:true}),async()=>!(await mine(E)).some(x=>x.topic==='taken')&&(await mine(E2)).some(x=>x.topic==='taken'));
await round('by age',E,()=>when(E,{person:A,age:10}),async()=>{const d=await one(`select * from documents where id='${F}'`);return d.date_text==='about 1971'&&d.aged===10&&!(await mine(E2)).some(x=>x.topic==='taken')});
await round('age of someone with no birthday',E,()=>when(E,{person:lou,age:8}),async()=>{const d=await one(`select * from documents where id='${F}'`);return d.date_text===null&&d.aged===8&&(await one(`select answer a from helper_questions where document_id='${F}' and topic='taken'`)).a==='Lou was about 8'});
ok('not for others to change',FT(await when(E2,{y:1980})));
await round('their birthday dates the photo',E2,()=>call(E2,'save_life_event',lou,'birth',1950,null,null,false,null,null,null,'{}'),async()=>(await one(`select date_text t from documents where id='${F}'`)).t==='about 1958');
await db.exec(`update documents set date_text=null,date_from=null,date_to=null where id='${F}'`);
await round('a birthday that cannot be right still saves',E,async()=>{return call(E,'save_life_event',lou,'birth',2020,null,null,false,null,null,null,JSON.stringify(await one(`select e.id,e.date_text,e.place_id from events e join event_people p on p.event_id=e.id where p.person_id='${lou}'`)))},async()=>(await one(`select date_text t from documents where id='${F}'`)).t===null);
await round('a plain date',E,()=>when(E,{y:1972,m:6}),async()=>{const d=await one(`select * from documents where id='${F}'`);return d.date_text==='June 1972'&&d.aged===null});
// All in the photo's own save, and one undo for everything.
await round('one save',E,async()=>{const r=await add(E,{});await page(E,r.document,1,r.save);const o={doc:r.document,set:r.save},a=await face(E,at(0.2),'new',{...o,name:'Zed Reed',near:A,rel:'child'}),b=await face(E,at(0.5),'new',{...o,name:'Pal',near:A,rel:'friend'}),c=await face(E,at(0.8),'unknown',o),d=await when(E,{...o,person:a.person,age:3}),again=await face(E,at(0.2),'person',{...o,person:G});if([a,b,c,again].some(x=>x.save!==r.save)||d!==r.save)return 'split '+JSON.stringify([r,a,b,c,d,again]);return r},async r=>/Photo of Rose Reed and Pal/.test((await one(`select note n from change_sets where id=${r.save}`)).n));
const o1=await add(E2,{});ok('not in someone else’s save',(await face(E,at(0.3,0.1),'unknown',{set:o1.save})).save!==o1.save);ok('nor another photo’s',(await face(E,at(0.35,0.1),'unknown',{set:up.save})).save===up.save&&(await face(E,at(0.35,0.1),'unknown',{doc:F,set:ph.save})).save!==ph.save);
ok('joining ends with the call',(await call(E,'tag_person',OLD,B,null,null,null))>o1.save);
for(const f of [`private.add_close(1,'${A}','friend','x','living')`,`private.photo_title('${F}')`,`private.carry_on(1,'${F}')`,`private.start_change('x')`])ok('inside '+f,no(await as(E,'select '+f)));
await db.exec(`insert into documents(id,kind,title,citation,originality,independence_group,rights) values('${U(62)}','photo','Photo added by X','c','o','g','r')`);
T.splice(0,99,...T0)}
await db.exec('set role anon');let r='ran';try{await db.query('select * from open_questions()')}catch(e){r=e.code}await db.exec('reset role');ok('strangers',r==='42501',r);
console.log('pass',pass,'fail',fail);process.exitCode=fail?1:0;
