import {PGlite} from '@electric-sql/pglite';import fs from 'fs';
// Languages: who may read and save translations, when one stops applying, and which language an app opens in.
const M=new URL('../migrations/',import.meta.url),db=new PGlite();
await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;create schema auth;create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('t.uid',true),'')::uuid$$;grant usage on schema auth to authenticated,service_role;create schema storage;create table storage.buckets(id text,name text,public bool,file_size_limit bigint);create table storage.objects(id int,bucket_id text,name text);alter default privileges in schema public grant all on tables to anon,authenticated,service_role;alter default privileges in schema public grant execute on functions to anon,authenticated,service_role;grant usage on schema public to anon,authenticated,service_role;`);
for(const f of fs.readdirSync(M).sort())await db.exec(fs.readFileSync(new URL(f,M),'utf8'));
const U=n=>`00000000-0000-4000-8000-0000000000${n}`,O=U(11),E=U(12),N=U(13),X=U(14),A=U(31);
let pass=0,fail=0;const ok=(n,c,x)=>{c?pass++:(fail++,console.log('FAIL',n,JSON.stringify(x)))};
await db.exec(`insert into auth.users values('${O}','o@x',now()),('${E}','e@x',now()),('${X}','x@x',now());insert into people(id,display_name,bio_md) values('${A}','Ana Reed','She sang.');insert into members(user_id,role) values('${O}','owner'),('${E}','editor');
insert into private.invites(email,role,person_id,language) values('n@x','editor','${A}','id');insert into auth.users values('${N}','N@x',now());`);
const as=async(role,uid,q,v=[])=>{await db.exec(`reset role;select set_config('t.uid','${uid??''}',false);set role ${role}`);try{return (await db.query(q,v)).rows}catch(e){return e.code+' '+e.message}finally{await db.exec('reset role')}};
const one=async q=>(await db.query(q)).rows[0],bad=x=>typeof x==='string',no=x=>/^42501/.test(x);
const K=(await one(`insert into upload_keys(name,key_hash,created_by,can_edit_data) values('k',repeat('b',64),'${O}',true) returning id`)).id,P=(await one(`insert into upload_keys(name,key_hash,created_by) values('p',repeat('c',64),'${O}') returning id`)).id;
const lang=async u=>(await one(`select language l from members where user_id='${u}'`)).l;
const save=(k,l,i)=>as('service_role',null,'select save_translations($1,$2,$3) n',[k,l,JSON.stringify(i)]);
const todo=async()=>(await as('service_role',null,`select texts_to_translate('id') r`))[0].r.map(x=>x.text);
const hash=async s=>(await one(`select private.text_hash('${s}') h`)).h,get=async(uid,s,role='authenticated')=>{const r=await as(role,uid,`select translations_for('id',$1) r`,[[await hash(s)]]);return bad(r)?r:Object.values(r[0].r)[0]};
ok('invited language',await lang(N)==='id');await as('authenticated',E,`select set_language('id')`);ok('own language',await lang(E)==='id'&&await lang(O)===null);ok('unknown language',bad(await as('authenticated',E,`select set_language('xx')`)));ok('anon sets none',no(await as('anon',null,`select set_language('id')`)));
ok('hash matches the app',await hash('Rosa’s é')===Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode('Rosa’s é'))).toString('hex'));
ok('listed',(await todo()).includes('She sang.'));ok('picture key',bad(await save(P,'id',[{from:'She sang.',to:'x'}])));ok('bad shape',bad(await save(K,'id',[{from:'She sang.'}])));ok('no such language',bad(await save(K,'fr',[{from:'a',to:'b'}])));
ok('saved',(await save(K,'id',[{from:'She sang.',to:'Dia bernyanyi.'}]))[0].n===1);ok('not listed',!(await todo()).includes('She sang.'));ok('read',await get(E,'She sang.')==='Dia bernyanyi.');
ok('strangers see none',await get(X,'She sang.')===undefined);ok('signed out',no(await get(null,'She sang.','anon')));
await save(K,'id',[{from:'She sang.',to:'Dia menyanyi.'}]);ok('replaced',await get(E,'She sang.')==='Dia menyanyi.');
await db.exec(`update people set bio_md='She sang hymns.'`);ok('new words are listed',(await todo()).includes('She sang hymns.'));await db.exec(`update people set bio_md='She sang.'`);ok('back again',!(await todo()).includes('She sang.'));
for(const q of [`insert into translations(lang,source_hash,text) values('id',repeat('a',64),'x')`,`update translations set text='x'`,'delete from translations',`select texts_to_translate('id')`,`select save_translations('${K}','id','[]')`,`select private.text_hash('a')`])ok('closed: '+q,no(await as('authenticated',O,q)));
// A memory told in Indonesian: new words drop the old English, and undo brings it back.
const mem=(await as('authenticated',E,`select add_memory(array['${A}']::uuid[],'Dia suka bernyanyi.',null) r`)),id=(await one('select id from documents where memory_by is not null')).id;ok('memory',!bad(mem));
await db.exec(`update documents set translation='She liked to sing.' where id='${id}'`);const r=await as('authenticated',E,`select edit_memory('${id}','Dia suka menari.','Dia suka bernyanyi.') r`);
const t=async()=>(await one(`select translation t from documents where id='${id}'`)).t;ok('translation dropped',!bad(r)&&await t()===null,r);await as('authenticated',E,`select undo_change(${r[0].r})`);ok('and back',await t()==='She liked to sing.');
console.log('pass',pass,'fail',fail);process.exitCode=fail?1:0;
