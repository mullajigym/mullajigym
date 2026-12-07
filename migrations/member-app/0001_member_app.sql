BEGIN;
CREATE TABLE IF NOT EXISTS gym_member_app_profiles (
  account_id integer PRIMARY KEY REFERENCES gym_accounts(id) ON DELETE CASCADE,
  member_id integer NOT NULL UNIQUE REFERENCES gym_members(id) ON DELETE CASCADE,
  preferences jsonb NOT NULL DEFAULT '{}'::jsonb,
  plan jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS gym_member_app_items (
  account_id integer NOT NULL REFERENCES gym_accounts(id) ON DELETE CASCADE,
  id varchar(150) NOT NULL,
  type varchar(20) NOT NULL CHECK(type IN ('workout','water','food','weight')),
  data jsonb NOT NULL,
  version integer NOT NULL DEFAULT 1 CHECK(version>0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(account_id,id)
);
CREATE INDEX IF NOT EXISTS gym_member_app_items_type ON gym_member_app_items(account_id,type);
CREATE TABLE IF NOT EXISTS gym_member_app_receipts (
  account_id integer NOT NULL REFERENCES gym_accounts(id) ON DELETE CASCADE,
  key varchar(150) NOT NULL,
  item_id varchar(150) NOT NULL,
  PRIMARY KEY(account_id,key)
);
CREATE TABLE IF NOT EXISTS gym_member_app_workout_links (
  account_id integer NOT NULL,
  item_id varchar(150) NOT NULL,
  set_index integer NOT NULL CHECK(set_index>=0 AND set_index<100),
  workout_id integer NOT NULL UNIQUE REFERENCES gym_workouts(id) ON DELETE CASCADE,
  source_hash varchar(64) NOT NULL,
  PRIMARY KEY(account_id,item_id,set_index),
  FOREIGN KEY(account_id,item_id) REFERENCES gym_member_app_items(account_id,id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS gym_member_app_passkeys (
  id varchar(1500) PRIMARY KEY,
  account_id integer NOT NULL REFERENCES gym_accounts(id) ON DELETE CASCADE,
  public_key bytea NOT NULL,
  counter bigint NOT NULL,
  transports jsonb NOT NULL,
  password_stamp varchar(64) NOT NULL
);
CREATE TABLE IF NOT EXISTS gym_member_app_challenges (
  id varchar(64) PRIMARY KEY,
  account_id integer REFERENCES gym_accounts(id) ON DELETE CASCADE,
  purpose varchar(12) NOT NULL CHECK(purpose IN ('AUTH','REGISTER')),
  challenge text NOT NULL,
  expires_at timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS gym_member_app_devices (
  token_hash varchar(64) PRIMARY KEY,
  account_id integer NOT NULL REFERENCES gym_accounts(id) ON DELETE CASCADE,
  password_stamp varchar(64) NOT NULL,
  expires_at timestamptz NOT NULL
);
COMMIT;
