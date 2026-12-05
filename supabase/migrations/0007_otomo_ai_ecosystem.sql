-- ==============================================================================
-- Migration 0007: Otomo-chan Independent AI Ecosystem Tables & RLS
-- Additive migration — preserves all existing tables and migrations (0001-0006).
-- ==============================================================================

-- Shared trigger function to maintain updated_at and preserve ownership
create or replace function public.ai_touch_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- 1. User Personality Profiles (user-owned, customizable, mode-aware)
create table if not exists public.ai_personalities (
  id                    uuid primary key default gen_random_uuid(),
  user_id               uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name                  text not null check (char_length(btrim(name)) between 1 and 80),
  mode                  text not null default 'casual' check (mode in ('casual', 'study', 'professional', 'custom')),
  character_description text not null default '' check (char_length(character_description) <= 500),
  personality_traits    text[] not null default array[]::text[],
  communication_style   text not null default 'natural, composed, encouraging' check (char_length(communication_style) <= 300),
  formality             integer not null default 45 check (formality between 0 and 100),
  humor                 integer not null default 40 check (humor between 0 and 100),
  friendliness          integer not null default 85 check (friendliness between 0 and 100),
  proactiveness         integer not null default 65 check (proactiveness between 0 and 100),
  response_length       text not null default 'balanced' check (response_length in ('concise', 'balanced', 'detailed')),
  emoji_usage           text not null default 'minimal' check (emoji_usage in ('none', 'minimal', 'moderate', 'expressive')),
  language_preferences  text not null default 'en' check (char_length(language_preferences) <= 32),
  system_instructions   text not null default '' check (char_length(system_instructions) <= 4000),
  is_default            boolean not null default false,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);

create index if not exists ai_personalities_user_idx on public.ai_personalities (user_id, updated_at desc);

alter table public.ai_personalities enable row level security;

drop policy if exists "ai_personalities: read own" on public.ai_personalities;
create policy "ai_personalities: read own" on public.ai_personalities
  for select using (user_id = auth.uid());

drop policy if exists "ai_personalities: insert own" on public.ai_personalities;
create policy "ai_personalities: insert own" on public.ai_personalities
  for insert with check (user_id = auth.uid());

drop policy if exists "ai_personalities: update own" on public.ai_personalities;
create policy "ai_personalities: update own" on public.ai_personalities
  for update using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "ai_personalities: delete own" on public.ai_personalities;
create policy "ai_personalities: delete own" on public.ai_personalities
  for delete using (user_id = auth.uid());

drop trigger if exists ai_personalities_touch on public.ai_personalities;
create trigger ai_personalities_touch
  before update on public.ai_personalities
  for each row execute function public.ai_touch_updated_at();

-- 2. Model Versions Registry (managed by admins, readable by authenticated users)
create table if not exists public.ai_model_versions (
  id              uuid primary key default gen_random_uuid(),
  model_key       text not null unique check (char_length(btrim(model_key)) between 1 and 160),
  display_name    text not null check (char_length(btrim(display_name)) between 1 and 120),
  runtime         text not null check (runtime in ('llama_cpp', 'vllm', 'hf_inference', 'webgpu', 'wasm_cpu', 'otomo_neural_lab')),
  version         text not null default '0.1.0',
  quantization    text not null default 'Q4_K_M',
  parameter_count text not null default 'unknown',
  hf_repo         text,
  status          text not null default 'active' check (status in ('active', 'experimental', 'deprecated', 'unavailable')),
  is_default      boolean not null default false,
  capabilities    jsonb not null default '{}'::jsonb,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

alter table public.ai_model_versions enable row level security;

drop policy if exists "ai_model_versions: read authenticated" on public.ai_model_versions;
create policy "ai_model_versions: read authenticated" on public.ai_model_versions
  for select to authenticated using (true);

drop policy if exists "ai_model_versions: admin manage" on public.ai_model_versions;
create policy "ai_model_versions: admin manage" on public.ai_model_versions
  for all using (public.is_admin()) with check (public.is_admin());

drop trigger if exists ai_model_versions_touch on public.ai_model_versions;
create trigger ai_model_versions_touch
  before update on public.ai_model_versions
  for each row execute function public.ai_touch_updated_at();

-- 3. AI Conversations (user-owned, soft-deletable)
create table if not exists public.ai_conversations (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title           text not null default 'New Chat' check (char_length(btrim(title)) between 1 and 160),
  pinned          boolean not null default false,
  summary         text check (summary is null or char_length(summary) <= 2000),
  personality_id  uuid references public.ai_personalities (id) on delete set null,
  model_id        text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  deleted_at      timestamptz
);

create index if not exists ai_conversations_user_updated_idx
  on public.ai_conversations (user_id, updated_at desc);

alter table public.ai_conversations enable row level security;

drop policy if exists "ai_conversations: read own" on public.ai_conversations;
create policy "ai_conversations: read own" on public.ai_conversations
  for select using (user_id = auth.uid());

drop policy if exists "ai_conversations: insert own" on public.ai_conversations;
create policy "ai_conversations: insert own" on public.ai_conversations
  for insert with check (user_id = auth.uid());

drop policy if exists "ai_conversations: update own" on public.ai_conversations;
create policy "ai_conversations: update own" on public.ai_conversations
  for update using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "ai_conversations: delete own" on public.ai_conversations;
create policy "ai_conversations: delete own" on public.ai_conversations
  for delete using (user_id = auth.uid());

drop trigger if exists ai_conversations_touch on public.ai_conversations;
create trigger ai_conversations_touch
  before update on public.ai_conversations
  for each row execute function public.ai_touch_updated_at();

-- 4. AI Messages (user-owned, linked to conversation)
create table if not exists public.ai_messages (
  id              uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.ai_conversations (id) on delete cascade,
  user_id         uuid not null default auth.uid() references auth.users (id) on delete cascade,
  role            text not null check (role in ('user', 'assistant', 'system', 'tool')),
  content         text not null check (char_length(content) <= 32000),
  expression      text,
  tool_calls      jsonb not null default '[]'::jsonb,
  tokens_used     integer,
  model_id        text,
  created_at      timestamptz not null default now()
);

create index if not exists ai_messages_conv_created_idx
  on public.ai_messages (conversation_id, created_at asc);
create index if not exists ai_messages_user_idx
  on public.ai_messages (user_id, created_at desc);

alter table public.ai_messages enable row level security;

drop policy if exists "ai_messages: read own" on public.ai_messages;
create policy "ai_messages: read own" on public.ai_messages
  for select using (
    user_id = auth.uid()
    and exists (
      select 1 from public.ai_conversations c
      where c.id = conversation_id and c.user_id = auth.uid()
    )
  );

drop policy if exists "ai_messages: insert own" on public.ai_messages;
create policy "ai_messages: insert own" on public.ai_messages
  for insert with check (
    user_id = auth.uid()
    and exists (
      select 1 from public.ai_conversations c
      where c.id = conversation_id and c.user_id = auth.uid()
    )
  );

drop policy if exists "ai_messages: delete own" on public.ai_messages;
create policy "ai_messages: delete own" on public.ai_messages
  for delete using (user_id = auth.uid());

-- 5. AI Memories (user-controlled, approval-gated, independent from conversations)
create table if not exists public.ai_memories (
  id                     uuid primary key default gen_random_uuid(),
  user_id                uuid not null default auth.uid() references auth.users (id) on delete cascade,
  category               text not null check (category in ('profile', 'preferences', 'projects', 'goals', 'important_facts', 'conversation_summaries')),
  content                text not null check (char_length(btrim(content)) between 1 and 2000),
  importance             integer not null default 3 check (importance between 1 and 5),
  approval_status        text not null default 'pending' check (approval_status in ('pending', 'approved', 'rejected')),
  is_active              boolean not null default true,
  source_conversation_id uuid references public.ai_conversations (id) on delete set null,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now()
);

create index if not exists ai_memories_user_status_idx
  on public.ai_memories (user_id, approval_status, is_active, importance desc);

alter table public.ai_memories enable row level security;

drop policy if exists "ai_memories: read own" on public.ai_memories;
create policy "ai_memories: read own" on public.ai_memories
  for select using (user_id = auth.uid());

drop policy if exists "ai_memories: insert own" on public.ai_memories;
create policy "ai_memories: insert own" on public.ai_memories
  for insert with check (user_id = auth.uid());

drop policy if exists "ai_memories: update own" on public.ai_memories;
create policy "ai_memories: update own" on public.ai_memories
  for update using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "ai_memories: delete own" on public.ai_memories;
create policy "ai_memories: delete own" on public.ai_memories
  for delete using (user_id = auth.uid());

drop trigger if exists ai_memories_touch on public.ai_memories;
create trigger ai_memories_touch
  before update on public.ai_memories
  for each row execute function public.ai_touch_updated_at();

-- 6. User AI Settings (privacy consent, active mode/personality, backend preference)
create table if not exists public.ai_user_settings (
  user_id               uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  preferred_backend     text not null default 'offline' check (preferred_backend in ('otomo_gateway', 'offline', 'cpu', 'webgpu')),
  preferred_model_id    text,
  active_personality_id uuid references public.ai_personalities (id) on delete set null,
  gateway_url           text,
  allow_cloud_processing boolean not null default false,
  memory_auto_extract   boolean not null default true,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);

alter table public.ai_user_settings enable row level security;

drop policy if exists "ai_user_settings: read own" on public.ai_user_settings;
create policy "ai_user_settings: read own" on public.ai_user_settings
  for select using (user_id = auth.uid());

drop policy if exists "ai_user_settings: insert own" on public.ai_user_settings;
create policy "ai_user_settings: insert own" on public.ai_user_settings
  for insert with check (user_id = auth.uid());

drop policy if exists "ai_user_settings: update own" on public.ai_user_settings;
create policy "ai_user_settings: update own" on public.ai_user_settings
  for update using (user_id = auth.uid()) with check (user_id = auth.uid());

drop trigger if exists ai_user_settings_touch on public.ai_user_settings;
create trigger ai_user_settings_touch
  before update on public.ai_user_settings
  for each row execute function public.ai_touch_updated_at();

-- 7. AI Usage & Telemetry (user-owned, token/latency tracking)
create table if not exists public.ai_usage (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null default auth.uid() references auth.users (id) on delete cascade,
  conversation_id   uuid references public.ai_conversations (id) on delete set null,
  model_id          text not null,
  backend           text not null,
  prompt_tokens     integer not null default 0 check (prompt_tokens >= 0),
  completion_tokens integer not null default 0 check (completion_tokens >= 0),
  total_tokens      integer not null default 0 check (total_tokens >= 0),
  latency_ms        integer not null default 0 check (latency_ms >= 0),
  status            text not null default 'ok' check (status in ('ok', 'cancelled', 'error', 'unavailable')),
  created_at        timestamptz not null default now()
);

create index if not exists ai_usage_user_created_idx on public.ai_usage (user_id, created_at desc);

alter table public.ai_usage enable row level security;

drop policy if exists "ai_usage: read own" on public.ai_usage;
create policy "ai_usage: read own" on public.ai_usage
  for select using (user_id = auth.uid() or public.is_admin());

drop policy if exists "ai_usage: insert own" on public.ai_usage;
create policy "ai_usage: insert own" on public.ai_usage
  for insert with check (user_id = auth.uid());

-- 8. User Study Documents / Notes (for searchNotes skill & future pgvector RAG)
create table if not exists public.ai_documents (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title       text not null check (char_length(btrim(title)) between 1 and 200),
  category    text not null default 'note' check (category in ('note', 'summary', 'syllabus', 'formula', 'other')),
  course_code text check (course_code is null or char_length(course_code) <= 24),
  content     text not null check (char_length(content) between 1 and 50000),
  tags        text[] not null default array[]::text[],
  metadata    jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index if not exists ai_documents_user_idx on public.ai_documents (user_id, updated_at desc);
create index if not exists ai_documents_fts_idx
  on public.ai_documents using gin (to_tsvector('english', coalesce(title, '') || ' ' || coalesce(content, '')));

alter table public.ai_documents enable row level security;

drop policy if exists "ai_documents: read own" on public.ai_documents;
create policy "ai_documents: read own" on public.ai_documents
  for select using (user_id = auth.uid());

drop policy if exists "ai_documents: insert own" on public.ai_documents;
create policy "ai_documents: insert own" on public.ai_documents
  for insert with check (user_id = auth.uid());

drop policy if exists "ai_documents: update own" on public.ai_documents;
create policy "ai_documents: update own" on public.ai_documents
  for update using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "ai_documents: delete own" on public.ai_documents;
create policy "ai_documents: delete own" on public.ai_documents
  for delete using (user_id = auth.uid());

drop trigger if exists ai_documents_touch on public.ai_documents;
create trigger ai_documents_touch
  before update on public.ai_documents
  for each row execute function public.ai_touch_updated_at();

-- Optional pgvector readiness (run manually when enabling semantic embeddings):
-- create extension if not exists vector;
-- alter table public.ai_documents add column if not exists embedding vector(384);
-- alter table public.ai_memories add column if not exists embedding vector(384);
