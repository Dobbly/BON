-- BON: document-compatible PostgreSQL storage.
-- The existing BON.html uses Firestore-like collection/document paths. This table
-- preserves those paths while moving the actual data to Supabase PostgreSQL.

create table if not exists public.bon_documents (
  collection_path text not null,
  doc_id text not null,
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint bon_documents_pk primary key (collection_path, doc_id),
  constraint bon_documents_path_check check (
    collection_path ~ '^[a-zA-Z0-9_-]+(/[a-zA-Z0-9_-]+)*$'
  )
);

create index if not exists bon_documents_collection_updated_idx
  on public.bon_documents (collection_path, updated_at desc);
create index if not exists bon_documents_created_data_idx
  on public.bon_documents (collection_path, ((data->>'createdAt')));

-- Do not expose this table directly to browser anon clients.
-- All browser requests go through Netlify Functions, which validate the
-- HttpOnly anonymous session cookie and use the server-side service role key.
alter table public.bon_documents enable row level security;
revoke all on table public.bon_documents from anon, authenticated;
grant all on table public.bon_documents to service_role;

-- Admin uses Supabase Dashboard directly (Table Editor / SQL Editor).
-- Do not add a service_role key to BON.html or any public frontend file.

-- Readable reporting views for Admin (open these in Table Editor / SQL Editor).
create or replace view public.bon_posts as
select doc_id as post_id, data->>'text' as text, data->>'tag' as tag,
       data->>'mood' as mood, nullif(data->>'createdAt','')::bigint as created_at_ms
from public.bon_documents where collection_path = 'posts';

create or replace view public.bon_replies as
select split_part(collection_path, '/', 2) as post_id, doc_id as reply_id,
       data->>'text' as text, nullif(data->>'createdAt','')::bigint as created_at_ms
from public.bon_documents where collection_path ~ '^posts/[^/]+/replies$';

create or replace view public.bon_answers as
select doc_id as answer_id, data->>'day' as day_key, data->>'q' as question_id,
       data->>'text' as answer, nullif(data->>'createdAt','')::bigint as created_at_ms
from public.bon_documents where collection_path = 'answers';

create or replace view public.bon_hugs as
select doc_id as hug_id, data->>'postId' as target_id,
       nullif(data->>'at','')::bigint as created_at_ms
from public.bon_documents where collection_path = 'hugs';

create or replace view public.bon_journal_entries as
select split_part(collection_path, '/', 3) as anonymous_user_id, doc_id as entry_id,
       data->>'text' as text, data->>'tag' as tag, data->>'mood' as mood,
       data->>'img' as image_data, nullif(data->>'createdAt','')::bigint as created_at_ms
from public.bon_documents
where collection_path ~ '^data/users/[^/]+$' and data ? 'createdAt';

create or replace view public.bon_deeds as
select doc_id as deed_id, data->>'text' as text, data->>'cat' as category,
       nullif(data->>'createdAt','')::bigint as created_at_ms
from public.bon_documents where collection_path = 'deeds';

create or replace view public.bon_event_comments as
select doc_id as comment_id, data->>'ev' as event_key, data->>'text' as text,
       nullif(data->>'at','')::bigint as created_at_ms
from public.bon_documents where collection_path = 'evcomments';

create or replace view public.bon_orders as
select d.doc_id as anonymous_user_id, x->>'id' as order_id, x->>'name' as customer_name,
       x->>'phone' as phone, x->>'email' as email, x->>'addr' as shipping_address,
       nullif(x->>'qty','')::integer as quantity, nullif(x->>'total','')::numeric as total,
       x->>'status' as status, x->>'vote' as event_vote,
       nullif(x->>'at','')::bigint as created_at_ms, x->>'note' as note
from public.bon_documents d
cross join lateral jsonb_array_elements(coalesce(d.data->'list','[]'::jsonb)) x
where d.collection_path = 'orders';

create or replace view public.bon_pledges as
select d.doc_id as anonymous_user_id, x as pledge,
       x->>'id' as pledge_id, x->>'name' as name, x->>'type' as type,
       x->>'status' as status, nullif(x->>'at','')::bigint as created_at_ms
from public.bon_documents d
cross join lateral jsonb_array_elements(coalesce(d.data->'list','[]'::jsonb)) x
where d.collection_path = 'pledges';

create or replace view public.bon_surveys as
select d.doc_id as anonymous_user_id, x as survey_response,
       x->>'id' as response_id, nullif(x->>'at','')::bigint as created_at_ms
from public.bon_documents d
cross join lateral jsonb_array_elements(coalesce(d.data->'list','[]'::jsonb)) x
where d.collection_path = 'survey';

create or replace view public.bon_pocount as
select doc_id as anonymous_user_id, nullif(data->>'qty','')::integer as quantity,
       data->>'vote' as event_vote, nullif(data->>'at','')::bigint as updated_at_ms
from public.bon_documents where collection_path = 'pocount';

create or replace view public.bon_funds as
select doc_id as event_key, data as fund_data
from public.bon_documents where collection_path = 'funds';

revoke all on public.bon_posts, public.bon_replies, public.bon_answers, public.bon_hugs,
  public.bon_journal_entries, public.bon_deeds, public.bon_event_comments,
  public.bon_orders, public.bon_pledges, public.bon_surveys, public.bon_pocount,
  public.bon_funds from anon, authenticated;

create or replace view public.bon_user_states as
select split_part(collection_path, '/', 3) as anonymous_user_id,
       doc_id as state_type, data as state_data, updated_at
from public.bon_documents
where collection_path ~ '^data/users/[^/]+$'
  and doc_id in ('planner', 'garden', 'mine', 'mydeeds');

revoke all on public.bon_user_states from anon, authenticated;

-- Initial event-fund records used by BON's existing event cards.
insert into public.bon_documents (collection_path, doc_id, data)
values
  ('funds', 'lost',  '{"raised":0,"inkind":0,"backers":0,"supporters":[]}'),
  ('funds', 'far',   '{"raised":0,"inkind":0,"backers":0,"supporters":[]}'),
  ('funds', 'deep',  '{"raised":0,"inkind":0,"backers":0,"supporters":[]}'),
  ('funds', 'talk',  '{"raised":0,"inkind":0,"backers":0,"supporters":[]}'),
  ('funds', 'speak', '{"raised":0,"inkind":0,"backers":0,"supporters":[]}')
on conflict (collection_path, doc_id) do nothing;
