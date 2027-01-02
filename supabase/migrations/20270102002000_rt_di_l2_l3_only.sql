-- DI and RT have L2 and L3 only. Keep exact academic codes, including
-- for two-level students. Never infer a promotion by incrementing a code.
begin;
set local lock_timeout='4s';

do $patch$
declare
 rule record; src text; hits integer;
begin
 for rule in select * from (values
   ('public.student_gate(text,text,jsonb)',
    $a$if p_action='create' and (v_spec not in$a$,
    $a$if p_action='create' and ((v_spec in ('RT','DI') and v_level='L1') or v_spec not in$a$,1),
   ('public.student_owner(text,jsonb)',
    $a$(s in ('BA','FC','TCM','GRH','SAE','IG','RT','DI') and l in ('L1','L2','L3'))$a$,
    $a$(s in ('BA','FC','TCM','GRH','SAE','IG') and l in ('L1','L2','L3')) or (s in ('RT','DI') and l in ('L2','L3'))$a$,1),
   ('public.student_admin(text,jsonb)',
    $a$v_spec in ('RT','DI') and v_level not in ('L1','L2','L3')$a$,
    $a$v_spec in ('RT','DI') and v_level not in ('L2','L3')$a$,2),
   ('public.student_roster_replace_admin(text,jsonb)',
    $a$elsif v_level not in ('L1','L2','L3','M1','M2')$a$,
    $a$elsif (v_spec in ('DI','RT') and v_level='L1') or v_level not in ('L1','L2','L3','M1','M2')$a$,1),
   ('public.student_roster_replace_admin(text,jsonb)',
    $a$if v_batch.status='completed' then return coalesce(v_batch.result,'{}'::jsonb); end if;$a$,
    $a$if v_batch.status='completed' then return coalesce(v_batch.result,'{}'::jsonb); end if;
    if v_batch.spec in ('DI','RT') and v_batch.level='L1' then raise exception 'bad_level'; end if;$a$,1),
   ('public.moderation_catalog()',
    $a$case when left(code,7)='MASTER_' then$a$,
    $a$case when code in ('RT','DI') then array['L2','L3'] when left(code,7)='MASTER_' then$a$,1),
   ('public.community_is_valid_class_room(text)',
    $a$select p_room ~$a$,
    $a$select p_room not in ('class:DI:L1','class:RT:L1') and p_room ~$a$,1),
   ('public.community_api(text,text,jsonb)',
    $a$sp.spec not in ('MASTER_FC','MASTER_IG') and lv.level in ('L1','L2','L3')$a$,
    $a$sp.spec not in ('MASTER_FC','MASTER_IG') and lv.level in ('L1','L2','L3') and not (lv.level='L1' and sp.spec in ('DI','RT'))$a$,1),
   ('public.community_api(text,text,jsonb)',
    $a$jsonb_agg(r.room order by r.room) from community_room_moderators r where r.profile=me.id$a$,
    $a$jsonb_agg(r.room order by r.room) from community_room_moderators r where r.profile=me.id and r.room not in ('class:DI:L1','class:RT:L1')$a$,1)
 ) as rules(signature,anchor,revised,expected)
 loop
   src:=pg_get_functiondef(rule.signature::regprocedure);
   hits:=(length(src)-length(replace(src,rule.revised,'')))/length(rule.revised);
   if hits=rule.expected then continue; end if;
   if hits<>0 or (length(src)-length(replace(src,rule.anchor,'')))/length(rule.anchor)<>rule.expected then
     raise exception 'Unexpected definition of %',rule.signature;
   end if;
   execute replace(src,rule.anchor,rule.revised);
 end loop;
end $patch$;

-- Reject invalid writes even from an old client. Preserve old data on databases
-- that have not yet reviewed previous enrollments. No retrospective relabeling.
do $constraints$
declare tbl regclass; clean boolean;
begin
 foreach tbl in array array['public.student_roster'::regclass,'public.student_roster_extra'::regclass,
                            'public.student_accounts'::regclass,'public.student_account_enrollments'::regclass] loop
   if not exists(select from pg_constraint where conrelid=tbl and conname='rt_di_student_levels') then
     execute format($q$alter table %s add constraint rt_di_student_levels
       check (spec not in ('RT','DI') or level in ('L2','L3')) not valid$q$,tbl);
   end if;
   execute format($q$select not exists(select from %s where spec in ('RT','DI') and level not in ('L2','L3'))$q$,tbl) into clean;
   if clean then execute format('alter table %s validate constraint rt_di_student_levels',tbl); end if;
 end loop;
end $constraints$;
notify pgrst,'reload schema';
commit;
