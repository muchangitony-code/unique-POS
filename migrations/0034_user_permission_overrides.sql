-- Persistent per-user module access overrides. Defaults remain defined in
-- src/lib/permissions.ts; this table stores only explicit overrides.
CREATE TABLE IF NOT EXISTS public.user_permission_overrides (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  module TEXT NOT NULL,
  allowed BOOLEAN NOT NULL,
  updated_by INTEGER REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT user_permission_overrides_user_module_key UNIQUE (user_id, module)
);

CREATE INDEX IF NOT EXISTS idx_user_permission_overrides_user_id
  ON public.user_permission_overrides(user_id);
