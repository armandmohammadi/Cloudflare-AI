-- Tie API keys to the current CLAI_USERNAME + CLAI_PASSWORD fingerprint.
-- After secret rotation, old keys stop working until recreated.
ALTER TABLE api_keys ADD COLUMN cred_fp TEXT NOT NULL DEFAULT '';
