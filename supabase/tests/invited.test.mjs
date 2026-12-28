import {PGlite} from '@electric-sql/pglite';import fs from 'fs';
// Only invited people get an account, in whichever order the invite and the sign-up come, and what someone added stays theirs.
const M=new URL('../migrations/',import.meta.url),db=new PGlite();
const boot=/db\.exec\(`(create role anon[\s\S]*?)`\)/.exec(fs.readFileSync(new URL('connect.test.mjs',import.meta.url),'utf8'))[1];
await db.exec(boot+'create role supabase_auth_admin;grant usage on schema auth to supabase_auth_admin;grant all on auth.users to supabase_auth_admin;');
for(const f of fs.readdirSync(M).sort())await db.exec(fs.readFileSync(new URL(f,M),'utf8'));
const U=n=>`00000000-0000-4000-8000-0000000000${n}`,A=U(31);
let pass=0,fail=0;const ok=(n,c,x)=>{c?pass++:(fail++,console.log('FAIL',n,JSON.stringify(x)))};
const run=async(role,uid,claude,q)=>{await db.exec(`reset role;select set_config('t.uid','${uid??''}',false),set_config('request.jwt.claims','${claude?'{"client_id":"c1"}':'{}'}',false);set role ${role}`);try{return (await db.query(q)).rows}catch(e){return e.code+' '+e.message}finally{await db.exec('reset role')}};
const bad=x=>typeof x==='string',signUp=(id,email)=>run('supabase_auth_admin',null,false,`insert into auth.users values('${id}','${email}',null)`),confirm=id=>run('supabase_auth_admin',null,false,`update auth.users set email_confirmed_at=now() where id='${id}'`);
const role=async id=>(await db.query(`select role from members where user_id='${id}'`)).rows[0]?.role,invite=(e,r)=>db.exec(`insert into private.invites(email,role) values('${e}','${r}')`);
// Signing up.
ok('stranger is refused',/^42501/.test(await signUp(U(11),'x@x')));ok('no email is refused',bad(await run('supabase_auth_admin',null,false,`insert into auth.users values('${U(11)}',null,null)`)));ok('no account',(await db.query('select 1 from auth.users')).rows.length===0);
await invite('e@x','editor');await invite('e2@x','editor');
ok('invited',!bad(await signUp(U(12),'E@x')));ok('not in before confirming',await role(U(12))===undefined);await confirm(U(12));ok('in',await role(U(12))==='editor');await signUp(U(13),'e2@x');await confirm(U(13));
// An account from before this rule, invited later.
await db.exec(`insert into auth.users values('${U(14)}','Late@x',now()),('${U(15)}','unsure@x',null)`);ok('waiting',await role(U(14))===undefined);
await invite('late@x','viewer');ok('let in when invited',await role(U(14))==='viewer');await invite('unsure@x','viewer');ok('not before their email is confirmed',await role(U(15))===undefined);
await db.exec(`update private.invites set email='e@x' where email='e@x'`);ok('role stays',await role(U(12))==='editor');
// What someone added stays theirs.
await db.exec(`insert into people(id,display_name) values('${A}','Ana Reed')`);
ok('memory',!bad(await run('authenticated',U(12),false,`select add_memory(array['${A}']::uuid[],'My words',null)`)));const doc=(await db.query('select id from documents')).rows[0].id;
const save=c=>run('authenticated',U(13),true,`select save_with_claude('test note','${JSON.stringify(c)}',false) r`),take={edit:'documents',key:{id:doc},set:{uploaded_by:U(13)}},row={kind:'letter',title:'t',citation:'c',originality:'o',independence_group:'g',rights:'r'};
for(const [n,c] of [['taking it over',[take]],['among others',[{add:'people',row:{display_name:'Ben Oak'}},take]],['adding as someone else',[{add:'documents',row:{...row,uploaded_by:U(12)}}]]])ok(n,/can't be set/.test(await save(c)));
ok('nothing kept',(await db.query('select 1 from people')).rows.length===1&&(await db.query(`select uploaded_by u from documents`)).rows[0].u===U(12));
ok('reword',/^42501/.test(await run('authenticated',U(13),false,`select edit_memory('${doc}','x','My words')`)));
ok('ordinary saves work',!bad(await save([{add:'documents',row},{edit:'documents',key:{id:doc},set:{to_read:false}}])));ok('not a list',/Send a list/.test(await run('authenticated',U(13),true,`select save_with_claude('test note','{}',false)`)));
console.log('pass',pass,'fail',fail);process.exitCode=fail?1:0;
