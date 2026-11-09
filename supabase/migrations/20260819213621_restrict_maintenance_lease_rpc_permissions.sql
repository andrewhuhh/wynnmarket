revoke all on function public.try_maintenance_lease(bigint, uuid, integer)
from public, anon, authenticated;
revoke all on function public.release_maintenance_lease(bigint, uuid)
from public, anon, authenticated;

grant execute on function public.try_maintenance_lease(bigint, uuid, integer) to service_role;
grant execute on function public.release_maintenance_lease(bigint, uuid) to service_role;
