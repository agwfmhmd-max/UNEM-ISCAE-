-- Restore DI L1 without changing any student's stored placement.
-- RT remains restricted to L2/L3. Preserve all authorization checks.
begin;
set local lock_timeout='4s';
do $patch$
declare rule record; src text; hits int;
begin
 for rule in select * from (values
   ('public.student_gate(text,text,jsonb)',
    $a$(v_spec in ('RT','DI') and v_level='L1')$a$,
    $a$(v_spec='RT' and v_level='L1')$a$,1),
   ('public.student_owner(text,jsonb)',
    $a$(s in ('BA','FC','TCM','GRH','SAE','IG') and l in ('L1','L2','L3')) or (s in ('RT','DI') and l in ('L2','L3'))$a$,
    $a$(s in ('BA','FC','TCM','GRH','SAE','IG','DI') and l in ('L1','L2','L3')) or (s='RT' and l in ('L2','L3'))$a$,1),
   ('public.student_admin(text,jsonb)',
    $a$(v_spec in ('RT','DI') and v_level not in ('L2','L3'))$a$,
    $a$(v_spec='RT' and v_level not in ('L2','L3')) or (v_spec='DI' and v_level not in ('L1','L2','L3'))$a$,2),
   ('public.student_roster_replace_admin(text,jsonb)',
    $a$(v_spec in ('DI','RT') and v_level='L1')$a$,
    $a$(v_spec='RT' and v_level='L1')$a$,1),
   ('public.student_roster_replace_admin(text,jsonb)',
    $a$v_batch.spec in ('DI','RT') and v_batch.level='L1'$a$,
    $a$v_batch.spec='RT' and v_batch.level='L1'$a$,1),
   ('public.moderation_catalog()',
    $a$when code in ('RT','DI') then array['L2','L3']$a$,
    $a$when code='RT' then array['L2','L3']$a$,1),
   ('public.community_is_valid_class_room(text)',
    $a$p_room not in ('class:DI:L1','class:RT:L1')$a$,
    $a$p_room <> 'class:RT:L1'$a$,1),
   ('public.community_api(text,text,jsonb)',
    $a$not (lv.level='L1' and sp.spec in ('DI','RT'))$a$,
    $a$not (lv.level='L1' and sp.spec='RT')$a$,1),
   ('public.community_api(text,text,jsonb)',
    $a$r.room not in ('class:DI:L1','class:RT:L1')$a$,
    $a$r.room <> 'class:RT:L1'$a$,1)
 ) as rules(signature,anchor,revised,expected)
 loop
   src:=pg_get_functiondef(rule.signature::regprocedure);
   hits:=(length(src)-length(replace(src,rule.revised,'')))/length(rule.revised);
   if hits=rule.expected and strpos(src,rule.anchor)=0 then continue; end if;
   if hits<>0 or (length(src)-length(replace(src,rule.anchor,'')))/length(rule.anchor)<>rule.expected then
     raise exception 'Unexpected definition of %',rule.signature;
   end if;
   execute replace(src,rule.anchor,rule.revised);
 end loop;
end $patch$;

do $constraints$
declare tbl regclass; validated boolean;
begin
 foreach tbl in array array['public.student_roster'::regclass,'public.student_roster_extra'::regclass,
                            'public.student_accounts'::regclass,'public.student_account_enrollments'::regclass] loop
   select convalidated into strict validated from pg_constraint
    where conrelid=tbl and conname='rt_di_student_levels' and contype='c';
   execute format($q$alter table %s drop constraint rt_di_student_levels,
     add constraint rt_di_student_levels check (
       (spec <> 'RT' or level in ('L2','L3')) and
       (spec <> 'DI' or level in ('L1','L2','L3'))
     ) not valid$q$,tbl);
   if validated then execute format('alter table %s validate constraint rt_di_student_levels',tbl); end if;
 end loop;
end $constraints$;

-- Cover moderators assigned while the DI L1 room was unavailable.
-- Preserve existing direct grants and limit the backfill to this room.
do $grants$
declare source_key text;
begin
 foreach source_key in array array['all','level:L1','spec:DI'] loop
   insert into public.community_room_moderators as existing(room,profile,assigned_by,grant_sources)
   select 'class:DI:L1',m.profile,m.assigned_by,array[source_key]
   from public.community_room_moderators m
   where m.room=case when source_key='all' then 'general' else source_key end
     and source_key=any(m.grant_sources)
   on conflict(room,profile) do update set grant_sources=array_append(existing.grant_sources,source_key)
     where not(source_key=any(existing.grant_sources));
 end loop;
end $grants$;
notify pgrst,'reload schema';
commit;
