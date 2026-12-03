create or replace function public.battle_join(p_player_id bigint)
returns jsonb language plpgsql security definer set search_path = public
as $$
declare
  waiting public.battle_queue%rowtype;
  current_queue public.battle_queue%rowtype;
  current_match public.battle_matches%rowtype;
  new_match public.battle_matches%rowtype;
  v_puzzle jsonb := '[[5,3,0,0,7,0,0,0,0],[6,0,0,1,9,5,0,0,0],[0,9,8,0,0,0,0,6,0],[8,0,0,0,6,0,0,0,3],[4,0,0,8,0,3,0,0,1],[7,0,0,0,2,0,0,0,6],[0,6,0,0,0,0,2,8,0],[0,0,0,4,1,9,0,0,5],[0,0,0,0,8,0,0,7,9]]'::jsonb;
  v_solution jsonb := '[[5,3,4,6,7,8,9,1,2],[6,7,2,1,9,5,3,4,8],[1,9,8,3,4,2,5,6,7],[8,5,9,7,6,1,4,2,3],[4,2,6,8,5,3,7,9,1],[7,1,3,9,2,4,8,5,6],[9,6,1,5,3,7,2,8,4],[2,8,7,4,1,9,6,3,5],[3,4,5,2,8,6,1,7,9]]'::jsonb;
begin
  perform pg_advisory_xact_lock(hashtext('sudoku_battle_matchmaking'));
  select * into current_queue from public.battle_queue where player_id=p_player_id for update;
  if found then
    if current_queue.match_id is not null then
      select * into current_match from public.battle_matches where id=current_queue.match_id;
      if found and current_match.status='active' then return public.battle_status(p_player_id); end if;
      delete from public.battle_queue where player_id=p_player_id;
    elsif current_queue.queued_at >= now() - interval '30 seconds' then
      return jsonb_build_object('status','waiting');
    else
      delete from public.battle_queue where player_id=p_player_id;
    end if;
  end if;
  delete from public.battle_queue where match_id is null and queued_at < now() - interval '30 seconds';
  select * into waiting from public.battle_queue
    where match_id is null and player_id <> p_player_id
    order by queued_at asc limit 1 for update skip locked;
  if found then
    insert into public.battle_matches(player_one, player_two, puzzle, solution)
      values (waiting.player_id, p_player_id, v_puzzle, v_solution)
      returning * into new_match;
    update public.battle_queue set match_id = new_match.id where player_id = waiting.player_id;
    insert into public.battle_queue(player_id, match_id) values (p_player_id, new_match.id);
    return jsonb_build_object('status','matched','match_id',new_match.id,'puzzle',new_match.puzzle);
  end if;
  insert into public.battle_queue(player_id, queued_at, match_id) values (p_player_id, now(), null);
  return jsonb_build_object('status','waiting');
end;
$$;
revoke all on function public.battle_join(bigint) from public, anon, authenticated;
grant execute on function public.battle_join(bigint) to service_role;