-- RT and DI are licence tracks. RIT stays the legacy schedule code only.
begin;
set local lock_timeout='4s';

-- Guard each replacement against drift. Keep the current RPCs, their existing
-- permission checks, login protections, and non-destructive import behavior.
do $patch$
declare
 rule record; src text; hits int;
begin
 for rule in select * from (values
   ('public.student_gate(text,text,jsonb)',       $a$'TCM','GRH','SAE','IG','MASTER_FC'$a$, $a$'TCM','GRH','SAE','IG','RT','DI','MASTER_FC'$a$,1),
   ('public.student_roster_replace_admin(text,jsonb)', $a$'TCM','GRH','SAE','IG','MASTER_FC'$a$, $a$'TCM','GRH','SAE','IG','RT','DI','MASTER_FC'$a$,1),
   ('public.student_owner(text,jsonb)', $a$'TCM','GRH','SAE','IG') and l in$a$, $a$'TCM','GRH','SAE','IG','RT','DI') and l in$a$,1),
   ('public.student_admin(text,jsonb)', $a$'TCM','GRH','SAE','IG','MASTER_FC'$a$, $a$'TCM','GRH','SAE','IG','RT','DI','MASTER_FC'$a$,2),
   ('public.student_admin(text,jsonb)', $a$v_level not in ('L1','L2','L3','M1','M2')$a$,
     $a$(v_level not in ('L1','L2','L3','M1','M2') or (v_spec in ('RT','DI') and v_level not in ('L1','L2','L3')))$a$,2),
   -- Eight licence tracks with three levels each, plus two masters with two each.
   ('public.student_roster_finish_levels(uuid[])','not between 2 and 22','not between 2 and 28',1),
   ('public.community_api(text,text,jsonb)', $a$'TCM','GRH','SAE','IG','MASTER_FC'$a$, $a$'TCM','GRH','SAE','IG','RT','DI','MASTER_FC'$a$,2),
   ('public.moderation_catalog()', $a$('SAE'),('IG'),('MASTER_FC')$a$, $a$('SAE'),('IG'),('RT'),('DI'),('MASTER_FC')$a$,1),
   ('public.portal_push_batch(text,text,text,uuid)', $a$'IG','GRH','TCM','SAE','MASTER_FC'$a$, $a$'IG','GRH','TCM','SAE','RT','DI','MASTER_FC'$a$,1)
 ) as rules(signature,anchor,expanded,expected)
 loop
   src:=pg_get_functiondef(rule.signature::regprocedure);
   hits:=(length(src)-length(replace(src,rule.expanded,'')))/length(rule.expanded);
   if hits=rule.expected then continue; end if;
   if hits<>0 or (length(src)-length(replace(src,rule.anchor,'')))/length(rule.anchor)<>rule.expected then
     raise exception 'Unexpected track validation in %',rule.signature;
   end if;
   execute replace(src,rule.anchor,rule.expanded);
 end loop;
end $patch$;

-- Leave the separate licence/master level constraint and unique indexes intact.
do $check$
declare prior text;
begin
 select pg_get_constraintdef(oid) into strict prior from pg_constraint
 where conrelid='public.student_account_enrollments'::regclass and conname='student_account_enrollments_spec_check';
 if strpos(prior,'''RT''::text')=0 then
   if strpos(prior,'''IG''::text')=0 then raise exception 'Unexpected enrollment constraint'; end if;
   alter table public.student_account_enrollments drop constraint student_account_enrollments_spec_check;
   execute 'alter table public.student_account_enrollments add constraint student_account_enrollments_spec_check '
     ||replace(prior,'''IG''::text','''IG''::text, ''RT''::text, ''DI''::text');
 elsif strpos(prior,'''DI''::text')=0 then
   raise exception 'Incomplete enrollment constraint';
 end if;
end $check$;

-- Extend only pre-existing grants covering all rooms or an entire level.
-- Single-room and other track assignments are never widened.
insert into public.community_room_moderators as existing(room,profile,assigned_by,grant_sources)
select c.room,m.profile,m.assigned_by,array['all']::text[]
  from public.community_room_moderators m cross join public.moderation_catalog() c
 where m.room='general' and 'all'=any(m.grant_sources) and c.spec in ('RT','DI')
on conflict(room,profile) do update set grant_sources=array_append(existing.grant_sources,'all')
 where not ('all'=any(existing.grant_sources));

insert into public.community_room_moderators as existing(room,profile,assigned_by,grant_sources)
select c.room,m.profile,m.assigned_by,array[m.room]
  from public.community_room_moderators m join public.moderation_catalog() c on m.room='level:'||c.level
 where m.room=any(m.grant_sources) and c.spec in ('RT','DI')
on conflict(room,profile) do update set grant_sources=array_append(existing.grant_sources,excluded.grant_sources[1])
 where not (excluded.grant_sources[1]=any(existing.grant_sources));

notify pgrst,'reload schema';
commit;
