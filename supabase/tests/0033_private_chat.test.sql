begin;

select plan(16);

-- WP-43, ADR-0012: private chat is an ordinary, server-based messaging
-- service. The database keeps each message once, as text, only for the
-- conversation's participants, never lets one change, and gives the
-- browser no direct access.

select is_empty(
  $$
    select role_name || ' ' || c.relname
    from pg_class as c
    join pg_namespace as n on n.oid = c.relnamespace
    cross join unnest(array['anon', 'authenticated']) as role_name
    where n.nspname = 'app' and c.relname like 'chat\_%' and c.relkind = 'r'
      and (
        has_table_privilege(role_name, c.oid, 'SELECT')
        or has_table_privilege(role_name, c.oid, 'INSERT')
        or has_table_privilege(role_name, c.oid, 'UPDATE')
        or has_table_privilege(role_name, c.oid, 'DELETE')
      )
  $$,
  'the browser roles cannot read or write any chat table'
);

-- Nothing of the end-to-end encryption is left (ADR-0012 §10).
select set_eq(
  $$
    select c.relname::text
    from pg_class as c
    join pg_namespace as n on n.oid = c.relnamespace
    where n.nspname = 'app' and c.relname like 'chat\_%' and c.relkind = 'r'
  $$,
  array['chat_conversations', 'chat_participants', 'chat_messages'],
  'chat is conversations, participants and messages'
);

select hasnt_function('app', 'end_auth_sessions', 'no device ends sign-in sessions');

-- A tripwire: a new column on a message (an attachment, a read receipt, a
-- copy of the text) changes this test on purpose, together with ADR-0012.
select set_eq(
  $$
    select a.attname::text
    from pg_attribute as a
    join pg_class as c on c.oid = a.attrelid
    join pg_namespace as n on n.oid = c.relnamespace
    where n.nspname = 'app' and c.relname = 'chat_messages'
      and a.attnum > 0 and not a.attisdropped
  $$,
  array['id', 'position', 'conversation_id', 'sender_user_id', 'body', 'created_at'],
  'a message is its text, who wrote it, where and when'
);

-- Anna (a1) and Bo (b1) are active; Dag (d1) is deactivated; Eva (e1) is
-- someone else.
insert into app.users (id, status, adult_confirmed_at) values
  ('00000000-0000-4000-8000-0000000000a1', 'active', now()),
  ('00000000-0000-4000-8000-0000000000b1', 'active', now()),
  ('00000000-0000-4000-8000-0000000000d1', 'deactivated', now()),
  ('00000000-0000-4000-8000-0000000000e1', 'active', now());

-- One private conversation per pair, its participants in uuid order.
insert into app.chat_conversations (id, kind, user_low_id, user_high_id, opened_via, created_by_user_id)
values ('00000000-0000-4000-8000-00000000cc01', 'private',
  '00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000b1',
  'friendship', '00000000-0000-4000-8000-0000000000a1');
insert into app.chat_participants (conversation_id, user_id) values
  ('00000000-0000-4000-8000-00000000cc01', '00000000-0000-4000-8000-0000000000a1'),
  ('00000000-0000-4000-8000-00000000cc01', '00000000-0000-4000-8000-0000000000b1');

select throws_ok(
  $$ insert into app.chat_conversations (kind, user_low_id, user_high_id, opened_via, created_by_user_id)
     values ('private', '00000000-0000-4000-8000-0000000000a1',
       '00000000-0000-4000-8000-0000000000b1', 'friendship',
       '00000000-0000-4000-8000-0000000000b1') $$,
  '23505',
  null,
  'a pair has one private conversation'
);

select throws_ok(
  $$ insert into app.chat_conversations (kind, user_low_id, user_high_id, opened_via, created_by_user_id)
     values ('private', '00000000-0000-4000-8000-0000000000b1',
       '00000000-0000-4000-8000-0000000000a1', 'friendship',
       '00000000-0000-4000-8000-0000000000b1') $$,
  '23514',
  null,
  'the pair is stored in one order only'
);

select throws_ok(
  $$ insert into app.chat_conversations (kind, user_low_id, user_high_id, opened_via, created_by_user_id)
     values ('private', '00000000-0000-4000-8000-0000000000a1',
       '00000000-0000-4000-8000-0000000000d1', 'friendship',
       '00000000-0000-4000-8000-0000000000a1') $$,
  '23001',
  null,
  'no new conversation with an account that takes no new activity'
);

create function pg_temp.say(sender uuid, body text)
returns void
language sql
as $$
  insert into app.chat_messages (conversation_id, sender_user_id, body)
  values ('00000000-0000-4000-8000-00000000cc01', sender, body)
$$;

select lives_ok(
  $$ select pg_temp.say('00000000-0000-4000-8000-0000000000a1', 'Hei!') $$,
  'a participant writes in the conversation'
);

select throws_ok(
  $$ select pg_temp.say('00000000-0000-4000-8000-0000000000e1', 'Hei!') $$,
  '23001',
  null,
  'nobody else writes in it'
);

select throws_ok(
  $$ select pg_temp.say('00000000-0000-4000-8000-0000000000b1', ' Hei ') $$,
  '23514',
  null,
  'a message is stored without space around it'
);

select throws_ok(
  $$ select pg_temp.say('00000000-0000-4000-8000-0000000000b1', repeat('x', 4001)) $$,
  '23514',
  null,
  'a message is at most as long as a case entry'
);

select throws_ok(
  $$ update app.chat_messages set body = 'Endret'
     where conversation_id = '00000000-0000-4000-8000-00000000cc01' $$,
  '23001',
  null,
  'a message is never changed'
);

select lives_ok(
  $$ select pg_temp.say('00000000-0000-4000-8000-0000000000b1', 'Hei selv!') $$,
  'the other participant answers'
);

select ok(
  (select array_agg(body order by position) = array['Hei!', 'Hei selv!']
   from app.chat_messages
   where conversation_id = '00000000-0000-4000-8000-00000000cc01'),
  'messages keep the order they were sent in'
);

select throws_ok(
  $$ update app.chat_participants set read_position = -1
     where user_id = '00000000-0000-4000-8000-0000000000a1' $$,
  '23514',
  null,
  'how far a participant has read is a message position'
);

-- A conversation goes with its messages.
delete from app.chat_conversations where id = '00000000-0000-4000-8000-00000000cc01';

select is_empty(
  $$ select 1 from app.chat_messages
     where conversation_id = '00000000-0000-4000-8000-00000000cc01' $$,
  'a deleted conversation leaves no message behind'
);

select * from finish();
rollback;
