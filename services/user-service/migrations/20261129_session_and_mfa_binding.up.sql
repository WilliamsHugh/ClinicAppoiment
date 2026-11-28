ALTER TABLE user_service.sessions ADD COLUMN IF NOT EXISTS provider_session_id UUID;
CREATE UNIQUE INDEX IF NOT EXISTS sessions_provider_session_id_unique
  ON user_service.sessions(provider_session_id) WHERE provider_session_id IS NOT NULL;

ALTER TABLE user_service.mfa_factors ADD COLUMN IF NOT EXISTS last_totp_counter BIGINT;

CREATE TABLE IF NOT EXISTS user_service.password_recovery_contexts (
  token_hash TEXT PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES user_service.users(id) ON DELETE CASCADE,
  credential TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (now() + interval '5 minutes')
);
CREATE INDEX IF NOT EXISTS password_recovery_contexts_expiry
  ON user_service.password_recovery_contexts(expires_at);
