-- ADR-0012: private chat is an ordinary, server-based messaging service.
--
-- The end-to-end encryption of ADR-0010 is gone, with everything only it
-- needed: account keys, devices, key packages, link requests, history
-- archives, recovery keys, the notice before first use, the per-device
-- delivery queue and the MLS group state of each conversation.
--
-- The product owner approved resetting chat in production (10 December
-- 2026): the server never held a readable message, so nothing encrypted is
-- made readable. Every conversation, and every notification that was only
-- about the encryption or pointed into the old conversations, is deleted.
-- What remains of a conversation's rules (who may start one, blocks, the
-- loan logistics channel, hiding, muting) is unchanged.
--
-- A message is stored once, as text, and read through the domain's
-- policies by the conversation's participants only. Its text never goes
-- into an event, a notification or a log.

-- 1. The reset (approved): notifications first, as their e-mail deliveries
--    point to them.
delete from app.notification_deliveries
where notification_id in (
  select id from app.notifications
  where kind in ('chat.new_messages', 'chat.device_linked', 'chat.account_key_reset')
);

delete from app.notifications
where kind in ('chat.new_messages', 'chat.device_linked', 'chat.account_key_reset');

delete from app.chat_conversations;

-- 2. Everything that existed only for the encryption.
drop table app.chat_deliveries;
drop table app.chat_messages;
drop table app.chat_group_members;
drop table app.chat_key_packages;
drop table app.chat_archive_parts;
drop table app.chat_recovery_keys;
drop table app.chat_recovery_prompts;
drop table app.chat_archives;
drop table app.chat_link_requests;
drop table app.chat_notice_acknowledgements;
drop table app.chat_device_labels;
drop table app.chat_devices;
drop table app.chat_account_keys;

drop function app.guard_chat_key_update();
drop function app.guard_new_chat_device();
drop function app.guard_chat_device_label();
drop function app.guard_loan_logistics_delivery();
drop function app.end_auth_sessions(text[]);

alter table app.chat_conversations
  drop column generation,
  drop column epoch;

comment on table app.chat_conversations is
  'Conversations: a private one per pair of people, or a loan logistics channel''s own (ADR-0012).';

-- 3. How far each participant has read, for their own unread messages and
--    notifications only. It is never shown to anyone else (PS-COM-004).
alter table app.chat_participants
  add column read_position bigint not null default 0 check (read_position >= 0);

comment on column app.chat_participants.read_position is
  'The newest message position this participant has read; shown to no one else (PS-COM-004).';

-- 4. The messages.
create table app.chat_messages (
  id uuid primary key default gen_random_uuid(),
  -- The order of all messages, for history pages and what is unread.
  position bigint generated always as identity unique,
  conversation_id uuid not null references app.chat_conversations (id) on delete cascade,
  sender_user_id uuid not null references app.users (id),
  -- As a case entry, so a party can put it before a case (PS-COM-013).
  body text not null check (
    body = btrim(body) and char_length(body) between 1 and 4000
  ),
  created_at timestamptz not null default clock_timestamp()
);

comment on table app.chat_messages is
  'Private messages (ADR-0012). Read only by the conversation''s participants, through the domain; never copied into events, notifications or logs.';

create index chat_messages_conversation_idx
  on app.chat_messages (conversation_id, position);

-- A message is never changed. It goes only with its conversation.
create trigger chat_messages_immutable
  before update on app.chat_messages
  for each row execute function app.reject_append_only_mutation();

create trigger chat_messages_active_accounts
  before insert on app.chat_messages
  for each row execute function app.require_active_accounts('sender_user_id');

-- The sender takes part in the conversation, and a loan logistics
-- conversation takes messages only while its channel is open, each short
-- (PS-COM-007). The domain decides both with the conversation held; this
-- catches anything that would go around it.
create function app.guard_new_chat_message()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (
    select 1 from app.chat_participants
    where conversation_id = new.conversation_id
      and user_id = new.sender_user_id
  ) then
    raise exception 'only a participant writes in conversation %', new.conversation_id
      using errcode = 'restrict_violation';
  end if;

  if exists (
    select 1
    from app.chat_conversations as conversation
    join app.loan_logistics_channels as channel
      on channel.id = conversation.loan_logistics_channel_id
    where conversation.id = new.conversation_id
      and (channel.closed_at is not null or char_length(new.body) > 500)
  ) then
    raise exception 'the logistics channel of conversation % takes no such message', new.conversation_id
      using errcode = 'restrict_violation';
  end if;

  return new;
end;
$$;

revoke execute on function app.guard_new_chat_message() from public;

create trigger chat_messages_guard
  before insert on app.chat_messages
  for each row execute function app.guard_new_chat_message();

-- 5. A copy in a case is now made by the server from the party's own
--    conversation, by the messages they chose (PS-COM-013).
comment on table app.case_entry_private_messages is
  'Copies of private messages a party chose from their own conversations, made by the server; append-only (PS-COM-013, ADR-0012 §4).';
