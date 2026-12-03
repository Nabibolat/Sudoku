create table if not exists public.battle_matches (
  id uuid primary key default gen_random_uuid(),
  player_one bigint not null references public.player_profiles(telegram_id) on delete cascade,
  player_two bigint not null references public.player_profiles(telegram_id) on delete cascade,
  puzzle jsonb not null,
  solution jsonb not null,
  status text not null default 'active' check (status in ('active','finished')),
  winner_id bigint references public.player_profiles(telegram_id),
  created_at timestamptz not null default now(),
  finished_at timestamptz,
  check (player_one <> player_two)
);
create table if not exists public.battle_queue (
  player_id bigint primary key references public.player_profiles(telegram_id) on delete cascade,
  queued_at timestamptz not null default now(),
  match_id uuid references public.battle_matches(id) on delete cascade
);
alter table public.battle_matches enable row level security;
alter table public.battle_queue enable row level security;
revoke all on public.battle_matches, public.battle_queue from anon, authenticated;
grant all on public.battle_matches, public.battle_queue to service_role;

create or replace function public.battle_join(p_player_id bigint)
returns jsonb language plpgsql security definer set search_path = public
as $$
declare
  waiting public.battle_queue%rowtype;
  new_match public.battle_matches%rowtype;
  v_puzzle jsonb := '[[5,3,0,0,7,0,0,0,0],[6,0,0,1,9,5,0,0,0],[0,9,8,0,0,0,0,6,0],[8,0,0,0,6,0,0,0,3],[4,0,0,8,0,3,0,0,1],[7,0,0,0,2,0,0,0,6],[0,6,0,0,0,0,2,8,0],[0,0,0,4,1,9,0,0,5],[0,0,0,0,8,0,0,7,9]]'::jsonb;
  v_solution jsonb := '[[5,3,4,6,7,8,9,1,2],[6,7,2,1,9,5,3,4,8],[1,9,8,3,4,2,5,6,7],[8,5,9,7,6,1,4,2,3],[4,2,6,8,5,3,7,9,1],[7,1,3,9,2,4,8,5,6],[9,6,1,5,3,7,2,8,4],[2,8,7,4,1,9,6,3,5],[3,4,5,2,8,6,1,7,9]]'::jsonb;
begin
  perform pg_advisory_xact_lock(hashtext('sudoku_battle_matchmaking'));
  delete from public.battle_queue where match_id is null and queued_at < now() - interval '30 seconds';
  select * into waiting from public.battle_queue
    where match_id is null and player_id <> p_player_id
    order by queued_at asc limit 1 for update skip locked;
  if found then
    insert into public.battle_matches(player_one, player_two, puzzle, solution)
      values (waiting.player_id, p_player_id, v_puzzle, v_solution)
      returning * into new_match;
    update public.battle_queue set match_id = new_match.id
      where player_id in (waiting.player_id, p_player_id);
    insert into public.battle_queue(player_id, match_id)
      values (p_player_id, new_match.id)
      on conflict (player_id) do update set match_id = excluded.match_id, queued_at = now();
    return jsonb_build_object('status','matched','match_id',new_match.id,'puzzle',new_match.puzzle);
  end if;
  insert into public.battle_queue(player_id, queued_at, match_id)
    values (p_player_id, now(), null)
    on conflict (player_id) do update set queued_at = now(), match_id = null;
  return jsonb_build_object('status','waiting');
end;
$$;

create or replace function public.battle_status(p_player_id bigint)
returns jsonb language plpgsql security definer set search_path = public
as $$
declare q public.battle_queue%rowtype; m public.battle_matches%rowtype;
begin
  select * into q from public.battle_queue where player_id = p_player_id;
  if not found then return jsonb_build_object('status','cancelled'); end if;
  if q.match_id is null then
    if q.queued_at < now() - interval '30 seconds' then
      delete from public.battle_queue where player_id = p_player_id and match_id is null;
      return jsonb_build_object('status','timeout');
    end if;
    return jsonb_build_object('status','waiting');
  end if;
  select * into m from public.battle_matches where id = q.match_id;
  if not found then return jsonb_build_object('status','cancelled'); end if;
  return jsonb_build_object('status',m.status,'match_id',m.id,'puzzle',m.puzzle,
    'winner_id',m.winner_id,'opponent_id',case when m.player_one = p_player_id then m.player_two else m.player_one end);
end;
$$;

create or replace function public.battle_cancel(p_player_id bigint)
returns jsonb language plpgsql security definer set search_path = public
as $$
declare q public.battle_queue%rowtype;
begin
  perform pg_advisory_xact_lock(hashtext('sudoku_battle_matchmaking'));
  select * into q from public.battle_queue where player_id = p_player_id for update;
  if not found then return jsonb_build_object('status','cancelled'); end if;
  if q.match_id is not null then return public.battle_status(p_player_id); end if;
  delete from public.battle_queue where player_id = p_player_id;
  return jsonb_build_object('status','cancelled');
end;
$$;

create or replace function public.battle_finish(p_player_id bigint, p_match_id uuid, p_grid jsonb)
returns jsonb language plpgsql security definer set search_path = public
as $$
declare m public.battle_matches%rowtype;
begin
  select * into m from public.battle_matches where id = p_match_id
    and (player_one = p_player_id or player_two = p_player_id) for update;
  if not found then raise exception 'Battle not found'; end if;
  if m.status = 'finished' then
    return jsonb_build_object('status','finished','winner_id',m.winner_id);
  end if;
  if p_grid is distinct from m.solution then raise exception 'Incorrect Sudoku solution'; end if;
  update public.battle_matches set status='finished', winner_id=p_player_id, finished_at=now()
    where id=p_match_id and status='active';
  select * into m from public.battle_matches where id=p_match_id;
  return jsonb_build_object('status',m.status,'winner_id',m.winner_id);
end;
$$;

revoke all on function public.battle_join(bigint), public.battle_status(bigint), public.battle_cancel(bigint), public.battle_finish(bigint,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.battle_join(bigint), public.battle_status(bigint), public.battle_cancel(bigint), public.battle_finish(bigint,uuid,jsonb) to service_role;
