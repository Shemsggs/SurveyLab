create table public.projects (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  unit text not null check (unit in ('m', 'ft', 'us-survey-ft', 'mm', 'cm', 'km')),
  server_sequence bigint not null default 0 check (server_sequence >= 0)
);

create table public.project_members (
  project_id uuid not null references public.projects(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('editor', 'viewer')),
  primary key (project_id, user_id)
);
create index project_members_user_id on public.project_members (user_id);

create table public.survey_points (
  project_id uuid not null references public.projects(id) on delete cascade,
  id uuid not null,
  point_number text not null check (char_length(btrim(point_number)) between 1 and 64),
  easting double precision not null check (abs(easting) between 1e-100 and 1e100 or easting = 0),
  northing double precision not null check (abs(northing) between 1e-100 and 1e100 or northing = 0),
  revision bigint not null check (revision > 0),
  deleted boolean not null default false,
  primary key (project_id, id),
  unique (project_id, revision)
);
create unique index active_point_number on public.survey_points(project_id, point_number) where not deleted;

create table public.point_observations (
  project_id uuid not null,
  point_id uuid not null,
  revision bigint not null,
  observed_by uuid references auth.users(id) on delete set null,
  observed_at timestamptz not null default now(),
  original jsonb not null,
  primary key (project_id, revision),
  foreign key (project_id, point_id) references public.survey_points(project_id, id) on delete cascade
);

create table public.applied_mutations (
  project_id uuid not null references public.projects(id) on delete cascade,
  mutation_id uuid not null,
  actor_id uuid references auth.users(id) on delete set null,
  request jsonb not null,
  result jsonb not null,
  primary key (project_id, mutation_id)
);

alter table public.projects enable row level security;
alter table public.project_members enable row level security;
alter table public.survey_points enable row level security;
alter table public.point_observations enable row level security;
alter table public.applied_mutations enable row level security;

revoke all on public.projects, public.project_members, public.survey_points, public.point_observations, public.applied_mutations from public, anon, authenticated;
grant select on public.projects, public.project_members, public.survey_points, public.point_observations to authenticated;

create function public.project_role(target uuid)
returns text language sql stable security definer set search_path = '' as $$
  select case when p.owner_id = auth.uid() then 'owner' else pm.role end
  from public.projects p
  left join public.project_members pm on pm.project_id = p.id and pm.user_id = auth.uid()
  where p.id = target and auth.uid() is not null
$$;

create policy view_project on public.projects for select to authenticated using (public.project_role(id) is not null);
create policy view_membership on public.project_members for select to authenticated
  using (user_id = (select auth.uid()) or public.project_role(project_id) = 'owner');
create policy view_points on public.survey_points for select to authenticated using (public.project_role(project_id) is not null);
create policy view_raw_observations on public.point_observations for select to authenticated using (public.project_role(project_id) is not null);

create function public.create_project(p_name text, p_unit text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare result uuid;
begin
  if auth.uid() is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  insert into public.projects(owner_id, name, unit) values (auth.uid(), btrim(p_name), p_unit) returning id into result;
  return result;
end;
$$;

create function public.set_project_member(p_project uuid, p_user uuid, p_role text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if public.project_role(p_project) is distinct from 'owner' then
    raise exception 'Only the project owner can manage membership.' using errcode = '42501';
  end if;
  perform 1 from public.projects where id = p_project for update;
  if p_user is null or p_user = auth.uid() or (p_role is not null and p_role not in ('editor', 'viewer')) then
    raise exception 'Choose a different account and a supported role.' using errcode = '22023';
  end if;
  if p_role is null then
    delete from public.project_members where project_id = p_project and user_id = p_user;
  else
    insert into public.project_members(project_id, user_id, role) values (p_project, p_user, p_role)
      on conflict (project_id, user_id) do update set role = excluded.role;
  end if;
end;
$$;

create function public.apply_point_mutation(p_project uuid, p_mutation uuid, p_point uuid, p_base bigint, p_change jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  role_name text := public.project_role(p_project);
  change_kind text := p_change ->> 'kind';
  current_point public.survey_points%rowtype;
  retry public.applied_mutations%rowtype;
  request jsonb := jsonb_build_object('point', p_point, 'base', p_base, 'change', p_change);
  result jsonb;
  revision_number bigint;
begin
  if role_name is null or role_name not in ('owner', 'editor') then
    raise exception 'You do not have permission to edit this project.' using errcode = '42501';
  end if;
  perform 1 from public.projects where id = p_project for update;
  role_name := public.project_role(p_project);
  if role_name is null or role_name not in ('owner', 'editor') then
    raise exception 'You do not have permission to edit this project.' using errcode = '42501';
  end if;
  if p_mutation is null or p_point is null or p_base is null or p_base < 0 or
      jsonb_typeof(p_change) is distinct from 'object' or change_kind is null or change_kind not in ('upsert', 'delete') or
      octet_length(p_change::text) > 4096 then
    raise exception 'Invalid point mutation.' using errcode = '22023';
  end if;
  select * into retry from public.applied_mutations where project_id = p_project and mutation_id = p_mutation;
  if found then
    if retry.actor_id is distinct from actor or retry.request is distinct from request then
      raise exception 'This mutation identifier was used for a different request.' using errcode = '22023';
    end if;
    return retry.result;
  end if;

  select * into current_point from public.survey_points where project_id = p_project and id = p_point;
  if coalesce(current_point.revision, 0) <> p_base or (change_kind = 'delete' and current_point.id is null) then
    return jsonb_build_object('status', 'conflict', 'point',
      case when current_point.id is null then null else to_jsonb(current_point) end);
  end if;
  if change_kind = 'upsert' and (
      jsonb_typeof(p_change -> 'number') is distinct from 'string' or
      jsonb_typeof(p_change -> 'easting') is distinct from 'string' or
      jsonb_typeof(p_change -> 'northing') is distinct from 'string' or
      (p_change - 'kind' - 'number' - 'easting' - 'northing') <> '{}'::jsonb or
      length(p_change ->> 'easting') > 100 or length(p_change ->> 'northing') > 100 or
      btrim(p_change ->> 'easting') !~ '^[+-]?([0-9]+([.][0-9]*)?|[.][0-9]+)([eE][+-]?[0-9]+)?$' or
      btrim(p_change ->> 'northing') !~ '^[+-]?([0-9]+([.][0-9]*)?|[.][0-9]+)([eE][+-]?[0-9]+)?$'
    ) then raise exception 'Provide one point ID, easting and northing as decimal text.' using errcode = '22023';
  end if;
  if change_kind = 'delete' and p_change <> '{"kind":"delete"}'::jsonb then
    raise exception 'Invalid delete mutation.' using errcode = '22023';
  end if;

  update public.projects set server_sequence = server_sequence + 1 where id = p_project
    returning server_sequence into revision_number;
  if change_kind = 'upsert' then
    insert into public.survey_points(project_id, id, point_number, easting, northing, revision)
      values (p_project, p_point, btrim(p_change ->> 'number'), (p_change ->> 'easting')::double precision,
        (p_change ->> 'northing')::double precision, revision_number)
      on conflict (project_id, id) do update set point_number = excluded.point_number,
        easting = excluded.easting, northing = excluded.northing, revision = excluded.revision, deleted = false
      returning * into current_point;
    insert into public.point_observations(project_id, point_id, revision, observed_by, original)
      values (p_project, p_point, revision_number, actor, p_change - 'kind');
  else
    update public.survey_points set deleted = true, revision = revision_number
      where project_id = p_project and id = p_point returning * into current_point;
  end if;

  result := jsonb_build_object('status', 'applied', 'point', to_jsonb(current_point));
  insert into public.applied_mutations(project_id, mutation_id, actor_id, request, result)
    values (p_project, p_mutation, actor, request, result);
  return result;
end;
$$;

revoke all on function public.project_role(uuid), public.create_project(text, text),
  public.set_project_member(uuid, uuid, text), public.apply_point_mutation(uuid, uuid, uuid, bigint, jsonb)
  from public, anon, authenticated;
grant execute on function public.project_role(uuid), public.create_project(text, text),
  public.set_project_member(uuid, uuid, text), public.apply_point_mutation(uuid, uuid, uuid, bigint, jsonb)
  to authenticated;
