-- Restrict execution of the existing RLS auto-enable event-trigger function.
-- The event trigger remains owned by postgres; ordinary API roles do not need direct EXECUTE access.
revoke all on function public.rls_auto_enable() from public, anon, authenticated;
grant execute on function public.rls_auto_enable() to service_role;
