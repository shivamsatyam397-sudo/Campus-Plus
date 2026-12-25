-- Supabase SQL Editor mein poora file ek baar Run karein
create table profiles (id uuid primary key references auth.users on delete cascade,
  login text unique not null, name text not null, role text not null,
  status text not null default 'pending' check (status in ('pending','approved','rejected')));
create table tickets (id bigint generated always as identity primary key,
  title text not null check (length(title) between 3 and 120),
  category text not null check (length(category)<=40),
  location text not null check (length(location) between 2 and 120),
  priority text not null default 'Medium' check (priority in ('High','Medium','Low')),
  status text not null default 'Reported', reporter uuid not null default auth.uid() references profiles,
  worker uuid references profiles, photo text, reopened int not null default 0,
  created_at timestamptz not null default now(), closed_at timestamptz);
create table logs (id bigint generated always as identity primary key,
  ticket_id bigint not null references tickets on delete cascade, text text not null, at timestamptz not null default now());

create function my_role() returns text language sql stable security definer set search_path=public as
$$ select role from profiles where id=auth.uid() and status='approved' $$;

create function new_user() returns trigger language plpgsql security definer set search_path=public as $$
declare r text := new.raw_user_meta_data->>'role';
begin
  if r is null or r not in ('Student','Faculty','Worker','Supervisor') then r := 'Student'; end if;
  insert into profiles(id,login,name,role) values (new.id, upper(split_part(new.email,'@',1)),
    left(coalesce(new.raw_user_meta_data->>'name','User'),40), r);
  return new;
end $$;
create trigger on_signup after insert on auth.users for each row execute function new_user();

create function first_log() returns trigger language plpgsql security definer set search_path=public as $$
begin insert into logs(ticket_id,text) select new.id, 'Reported by '||name from profiles where id=new.reporter; return new; end $$;
create trigger on_ticket after insert on tickets for each row execute function first_log();

alter table profiles enable row level security;
alter table tickets enable row level security;
alter table logs enable row level security;
create policy p_read on profiles for select to authenticated using
  (id=auth.uid() or my_role() in ('Admin','Supervisor') or (my_role() is not null and role='Worker'));
create policy t_read on tickets for select to authenticated using
  (my_role() in ('Admin','Supervisor') or (my_role() is not null and auth.uid() in (reporter,worker)));
create policy t_add on tickets for insert to authenticated with check
  (my_role() in ('Student','Faculty','Admin') and reporter=auth.uid());
create policy t_del on tickets for delete to authenticated using
  (my_role()='Admin' or (my_role() is not null and reporter=auth.uid() and status='Reported'));
create policy l_read on logs for select to authenticated using (exists(select 1 from tickets t where t.id=ticket_id));
revoke insert, update on tickets from anon, authenticated;
grant insert (title,category,location) on tickets to authenticated;

-- Status sirf isi function se badalta hai, role aur current status check karke
create function act(t_id bigint, action text, arg1 text default null, arg2 text default null)
returns void language plpgsql security definer set search_path=public as $$
declare t tickets; r text := my_role(); me text; msg text;
begin
  select * into t from tickets where id=t_id for update;
  select name into me from profiles where id=auth.uid();
  if r is null or t.id is null then raise exception 'Not allowed'; end if;
  if action='assign' and r in ('Supervisor','Admin') and t.status in ('Reported','Assigned','Reopened') then
    if not exists(select 1 from profiles where id=arg1::uuid and role='Worker' and status='approved') then raise exception 'Choose a worker'; end if;
    update tickets set worker=arg1::uuid, priority=arg2, status='Assigned' where id=t_id;
    select 'Assigned to '||name into msg from profiles where id=arg1::uuid;
  elsif action='start' and t.worker=auth.uid() and r='Worker' and t.status in ('Assigned','Reopened') then
    update tickets set status='In progress' where id=t_id; msg := 'Work started';
  elsif action='resolve' and t.worker=auth.uid() and r='Worker' and t.status='In progress' then
    if coalesce(trim(arg1),'')='' or not exists(select 1 from storage.objects where bucket_id='proofs' and name=arg2)
      then raise exception 'Note and photo required'; end if;
    update tickets set status='Resolved', photo=arg2 where id=t_id; msg := 'Resolved: '||left(arg1,200);
  elsif action='verify' and t.reporter=auth.uid() and t.status='Resolved' then
    update tickets set status='Verified', closed_at=now() where id=t_id; msg := 'Fix verified';
  elsif action='reopen' and t.reporter=auth.uid() and t.status='Resolved' then
    update tickets set status='Reopened', reopened=reopened+1 where id=t_id; msg := 'Reopened, not fixed';
  else raise exception 'Not allowed';
  end if;
  insert into logs(ticket_id,text) values (t_id, msg||' ('||me||')');
end $$;

create function set_user(u uuid, new_status text, new_role text) returns void
language plpgsql security definer set search_path=public as $$
begin
  if my_role() is distinct from 'Admin' or u=auth.uid() then raise exception 'Not allowed'; end if;
  if new_role not in ('Student','Faculty','Worker','Supervisor','Admin') then raise exception 'Bad role'; end if;
  update profiles set status=new_status, role=new_role where id=u;
  if new_status<>'approved' or new_role<>'Worker' then
    update tickets set worker=null, status='Reported' where worker=u and status not in ('Resolved','Verified');
  end if;
end $$;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values
  ('cards','cards',false,2097152,'{image/jpeg}'), ('proofs','proofs',false,2097152,'{image/jpeg}');
create policy card_add on storage.objects for insert to authenticated with check (bucket_id='cards' and name=auth.uid()||'.jpg');
create policy card_read on storage.objects for select to authenticated using (bucket_id='cards' and (name=auth.uid()||'.jpg' or my_role()='Admin'));
create policy card_del on storage.objects for delete to authenticated using (bucket_id='cards' and my_role()='Admin');
create policy proof_add on storage.objects for insert to authenticated with check
  (bucket_id='proofs' and my_role()='Worker' and split_part(name,'/',1)=auth.uid()::text);
create policy proof_read on storage.objects for select to authenticated using (bucket_id='proofs' and my_role() is not null);
