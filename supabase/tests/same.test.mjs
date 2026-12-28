import {PGlite} from '@electric-sql/pglite';import fs from 'fs';
// The same change by hand, with a key and by a member's Claude: what follows from it is the same, and one undo takes back all of it.
const M=new URL('../migrations/',import.meta.url),db=new PGlite();
await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;create schema auth;create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('t.uid',true),'')::uuid$$;grant usage on schema auth to authenticated,service_role;create schema storage;create table storage.buckets(id text,name text,public bool,file_size_limit bigint);create table storage.objects(id int,bucket_id text,name text);alter default privileges in schema public grant all on tables to anon,authenticated,service_role;alter default privileges in schema public grant execute on functions to anon,authenticated,service_role;grant usage on schema public to anon,authenticated,service_role;`);
for(const f of fs.readdirSync(M).sort())await db.exec(fs.readFileSync(new URL(f,M),'utf8'));
const U=n=>`00000000-0000-4000-8000-0000000000${n}`,O=U(11),BIO='A life story.';
await db.exec(`insert into auth.users values('${O}','o@x',now());insert into members values('${O}','owner')`);
const K=(await db.query(`insert into upload_keys(name,key_hash,created_by,can_edit_data) values('k',repeat('a',64),'${O}',true) returning id`)).rows[0].id;
let pass=0,fail=0,n=40;const ok=(name,c,x)=>{c?pass++:(fail++,console.log('FAIL',name,JSON.stringify(x)))};
const one=async q=>(await db.query(q)).rows[0],bad=x=>typeof x==='string';
const as=async(role,claude,q,v)=>{await db.exec(`reset role;select set_config('t.uid','${role==='authenticated'?O:''}',false),set_config('request.jwt.claims','${claude?'{"client_id":"c"}':'{}'}',false);set role ${role}`);try{return (await db.query(q,v)).rows[0].r}catch(e){return e.code+' '+e.message}finally{await db.exec('reset role')}};
const hand=(f,...v)=>as('authenticated',false,`select ${f}(${v.map((_,i)=>'$'+(i+1)).join(',')}) r`,v);
const ways={key:c=>as('service_role',false,'select save_family_changes($1,$2,$3,false) r',[K,'test note',JSON.stringify(c)]),claude:c=>as('authenticated',true,'select save_with_claude($1,$2,false) r',['test note',JSON.stringify(c)])};
const T=['people','claims','claim_evidence','person_names','events','event_people','documents','document_people'];
const snap=async()=>JSON.stringify((await db.query(T.map(t=>`select '${t}' t,(to_jsonb(x))::text j from ${t} x`).join(' union all ')+' order by 1,2')).rows);
const person=async(status='living',bio=BIO)=>{const id=U(n++);await db.query('insert into people(id,display_name,living_status,bio_md) values($1,$2,$3,$4)',[id,'Ana Reed',status,bio]);return id};
const now=async id=>{const r=await one(`select living_status s,bio_stale b,display_name d,bio_md m,(select string_agg(kind||':'||as_written,',') from person_names where person_id=people.id) n from people where id='${id}'`);return [r.s,r.b?'stale':'fine',r.d,r.n].join('|')};
const death=(id,grade='probable')=>[{add:'claims',as:'c',row:{statement:'s',grade}},{add:'events',as:'e',row:{kind:'death',date_text:'2001',date_from:'2001-01-01',date_to:'2001-12-31',claim_id:'$c'}},{add:'event_people',row:{event_id:'$e',person_id:id,role:'subject'}}];
const bio=(id,more={})=>({edit:'people',key:{id},set:{bio_md:'A new story.',...more}});
/** Saves, checks, then undoes it and puts it back, comparing every table each time. */
const round=async(name,id,save,want)=>{const a=await snap(),r=await save(),no=r?.save??r?.saved??r,is=await now(id);ok(name,!bad(r)&&is===want,[r,is,want]);if(bad(r))return r;const b=await snap(),u=await hand('undo_change',no);ok(name+': undo',!bad(u)&&(await snap())===a,u);const p=await hand('undo_change',u);ok(name+': put back',!bad(p)&&(await snap())===b,p);return r};

const DIED='deceased|stale|Ana Reed|',NAMED='living|stale|Ana Oak|variant:Ana Reed';let id=await person();
await round('death by hand',id,()=>hand('save_life_event',id,'death',2001,null,null,false,null,null,null,'{}'),DIED);
id=await person();await round('name by hand',id,()=>hand('rename_person',id,'Ana Oak','Ana Reed'),NAMED);
for(const [way,save] of Object.entries(ways)){
  const go=async(name,change,want,start)=>{const p=await person(...(start??[]));return [p,await round(`${way}: ${name}`,p,()=>save(change(p)),want)]};
  await go('death',p=>death(p),DIED);
  await go('new name',p=>[{edit:'people',key:{id:p},set:{display_name:'Ana Oak'}}],NAMED);
  await go('story written after',p=>[...death(p),bio(p)],'deceased|fine|Ana Reed|');
  await go('story written before',p=>[bio(p),...death(p)],'deceased|fine|Ana Reed|');
  await go('story and name at once',p=>[bio(p,{display_name:'Ana Oak'})],'living|fine|Ana Oak|variant:Ana Reed');
  await go('no story to rewrite',p=>death(p),'deceased|fine|Ana Reed|',['living',null]);
  await go('already died',p=>death(p),'deceased|fine|Ana Reed|',['deceased']);
  await go('status said first',p=>[{edit:'people',key:{id:p},set:{living_status:'deceased'}},...death(p)],DIED);
  await go('disproven death',p=>death(p,'disproven'),'living|fine|Ana Reed|');
  await go('only a witness',p=>death(p).map(c=>c.add==='event_people'?{...c,row:{...c.row,role:'witness'}}:c),'living|fine|Ana Reed|');
  await go('old name kept once',p=>[{add:'person_names',row:{person_id:p,kind:'birth',as_written:'Ana Reed'}},{edit:'people',key:{id:p},set:{display_name:'Ana Oak'}}],'living|stale|Ana Oak|birth:Ana Reed');
  await go('something else',p=>[{edit:'people',key:{id:p},set:{sex:'female'}}],'living|fine|Ana Reed|');
  // A lead that a record later settles.
  const [p,r]=await go('possible death',x=>death(x,'possible'),'living|fine|Ana Reed|');
  await round(`${way}: settled later`,p,()=>save([{edit:'claims',key:{id:r.ids.c},set:{grade:'proven'}}]),DIED);
  await round(`${way}: story rewritten later`,p,()=>save([bio(p)]),'deceased|fine|Ana Reed|');
}
// Joining two people puts their stories together and then asks for a rewrite, so that has to stick.
{const p=await person(),set=(await one(`insert into change_sets(note,made_with,made_by) values('Joined','app','${O}') returning id`)).id;
await db.query(`select private.edit_row($1,'people',$2,'{"bio_md":"Two stories.","living_status":"deceased"}')`,[set,p]);await db.query('select private.stale($1,$2)',[set,p]);
ok('a joined story still needs a rewrite',(await now(p))==='deceased|stale|Ana Reed|',await now(p));const u=await hand('undo_change',set);ok('joined: undo',!bad(u)&&(await now(p))==='living|fine|Ana Reed|',u)}
for(const f of [`private.is_undo(1)`,`private.stale(1,'${id}')`])ok('closed: '+f,/^42501/.test(await as('authenticated',true,`select ${f} r`,[])));
console.log('pass',pass,'fail',fail);process.exitCode=fail?1:0;
