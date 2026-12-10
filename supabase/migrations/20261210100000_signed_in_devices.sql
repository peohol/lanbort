-- Mine enheter: the devices signed in to an account (ADR-0012 §9). A device
-- is a sign-in session at the auth provider; the account sees its own and
-- can sign any of them out. The provider keeps sessions in its own schema,
-- which the server's role does not reach, so these two functions are the
-- only way in, and each reaches only the sessions of the account it is
-- given. The domain gives the signed-in caller's own account.

-- The account's sign-ins that have not ended: when each began, when it was
-- last used (a sign-in is renewed while it is used) and what its browser
-- said it is. The user agent is cut short, since only its start is read.
create function app.signed_in_sessions(account uuid)
returns table (
  session_id uuid,
  signed_in_at timestamptz,
  last_active_at timestamptz,
  user_agent text
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    session.id,
    session.created_at,
    greatest(
      session.created_at,
      session.updated_at,
      session.refreshed_at at time zone 'UTC'
    ),
    left(session.user_agent, 512)
  from app.auth_identities identity
  join auth.sessions session on session.user_id::text = identity.subject
  where identity.user_id = $1
    and identity.provider = 'supabase'
    and (session.not_after is null or session.not_after > now());
$$;

-- Signs one of the account's devices out: the provider then refuses the
-- session at once, on its next request. False when the account has no such
-- session, whoever's it is.
create function app.end_signed_in_session(account uuid, session uuid)
returns boolean
language sql
security definer
set search_path = ''
as $$
  with ended as (
    delete from auth.sessions session
    using app.auth_identities identity
    where session.id = $2
      and session.user_id::text = identity.subject
      and identity.user_id = $1
      and identity.provider = 'supabase'
    returning 1
  )
  select exists (select from ended);
$$;

revoke execute on function app.signed_in_sessions(uuid) from public;
revoke execute on function app.end_signed_in_session(uuid, uuid) from public;
grant execute on function app.signed_in_sessions(uuid) to lanbort_app;
grant execute on function app.end_signed_in_session(uuid, uuid) to lanbort_app;
