-- Desktop authorization codes are single-use: the first redemption records the code's jti
-- here and any later one is refused. Rows are dropped by the scheduled cleanup once the
-- code itself has expired (expires_at, Unix ms).
CREATE TABLE IF NOT EXISTS desktop_auth_code_redemptions (
  jti TEXT PRIMARY KEY,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_desktop_auth_code_redemptions_expiry ON desktop_auth_code_redemptions (expires_at);

-- Wrong tries of an email verification code; the code is void after 5 (codes an
-- administrator issues stay valid for a day).
ALTER TABLE email_verification_codes ADD COLUMN attempts INTEGER NOT NULL DEFAULT 0;
