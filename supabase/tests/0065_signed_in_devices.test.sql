begin;

select plan(11);

-- Mine enheter (ADR-0012 §9): an account reads and ends only its own
-- sign-in sessions, and only the server's role may ask.

-- Two accounts (a1, a2), each with its provider identity.
insert into app.users (id, status, adult_confirmed_at) values
  ('00000000-0000-4000-8000-0000000065a1', 'active', now()),
  ('00000000-0000-4000-8000-0000000065a2', 'active', now());

insert into auth.users (id) values
  ('00000000-0000-4000-8000-0000000065f1'),
  ('00000000-0000-4000-8000-0000000065f2');

insert into app.auth_identities (provider, subject, user_id) values
  ('supabase', '00000000-0000-4000-8000-0000000065f1', '00000000-0000-4000-8000-0000000065a1'),
  ('supabase', '00000000-0000-4000-8000-0000000065f2', '00000000-0000-4000-8000-0000000065a2');

-- a1 is signed in on two devices, one used an hour ago, and had a session
-- that ran out; a2 on one.
insert into auth.sessions (id, user_id, created_at, updated_at, refreshed_at, not_after, user_agent) values
  ('00000000-0000-4000-8000-00000065e001', '00000000-0000-4000-8000-0000000065f1',
   now() - interval '3 days', now() - interval '3 days',
   (now() - interval '1 hour') at time zone 'UTC', null,
   'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)'),
  ('00000000-0000-4000-8000-00000065e002', '00000000-0000-4000-8000-0000000065f1',
   now() - interval '1 day', now() - interval '1 day', null, null, null),
  ('00000000-0000-4000-8000-00000065e003', '00000000-0000-4000-8000-0000000065f1',
   now() - interval '9 days', now() - interval '9 days', null,
   now() - interval '1 day', null),
  ('00000000-0000-4000-8000-00000065e004', '00000000-0000-4000-8000-0000000065f2',
   now(), now(), null, null, 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)');

select ok(
  not has_function_privilege('authenticated', 'app.signed_in_sessions(uuid)', 'EXECUTE')
    and not has_function_privilege('anon', 'app.signed_in_sessions(uuid)', 'EXECUTE')
    and not has_function_privilege('authenticated', 'app.end_signed_in_session(uuid, uuid)', 'EXECUTE')
    and not has_function_privilege('anon', 'app.end_signed_in_session(uuid, uuid)', 'EXECUTE'),
  'neither the browser''s roles nor anyone else may ask'
);

select ok(
  has_function_privilege('lanbort_app', 'app.signed_in_sessions(uuid)', 'EXECUTE')
    and has_function_privilege('lanbort_app', 'app.end_signed_in_session(uuid, uuid)', 'EXECUTE'),
  'the server''s role may'
);

select results_eq(
  $$ select session_id::text from app.signed_in_sessions('00000000-0000-4000-8000-0000000065a1') order by signed_in_at $$,
  array['00000000-0000-4000-8000-00000065e001', '00000000-0000-4000-8000-00000065e002'],
  'an account sees its own sessions that have not ended, and no one else''s'
);

select ok(
  (select last_active_at between now() - interval '61 minutes' and now() - interval '59 minutes'
   from app.signed_in_sessions('00000000-0000-4000-8000-0000000065a1')
   where session_id = '00000000-0000-4000-8000-00000065e001'),
  'a session was last used when it was last renewed'
);

select is(
  (select user_agent from app.signed_in_sessions('00000000-0000-4000-8000-0000000065a1')
   where session_id = '00000000-0000-4000-8000-00000065e001'),
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)',
  'with what its browser said it is'
);

select is_empty(
  $$ select * from app.signed_in_sessions('00000000-0000-4000-8000-0000000065aa') $$,
  'an account without an identity has none'
);

select is(
  app.end_signed_in_session('00000000-0000-4000-8000-0000000065a1', '00000000-0000-4000-8000-00000065e004'),
  false,
  'an account cannot end another''s session'
);

select isnt_empty(
  $$ select 1 from auth.sessions where id = '00000000-0000-4000-8000-00000065e004' $$,
  'which is left as it was'
);

select is(
  app.end_signed_in_session('00000000-0000-4000-8000-0000000065a1', '00000000-0000-4000-8000-00000065e002'),
  true,
  'an account ends one of its own sessions'
);

select results_eq(
  $$ select id::text from auth.sessions where user_id = '00000000-0000-4000-8000-0000000065f1' order by created_at $$,
  array['00000000-0000-4000-8000-00000065e003', '00000000-0000-4000-8000-00000065e001'],
  'and only that one'
);

select is(
  app.end_signed_in_session('00000000-0000-4000-8000-0000000065a1', '00000000-0000-4000-8000-00000065e002'),
  false,
  'ending it again finds nothing'
);

select * from finish();
rollback;
