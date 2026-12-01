BEGIN;
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE TABLE IF NOT EXISTS user_credential(id bigserial primary key, party_id bigint, username text unique, password_hash text, active boolean);
CREATE TABLE IF NOT EXISTS auth_rate_limit(scope text,subject_hash text, window_started_at timestamptz,request_count int,unique(scope,subject_hash,window_started_at));
INSERT INTO party VALUES (3),(4);
INSERT INTO user_credential(party_id,username,password_hash,active) SELECT id, 'simfan'||id,crypt('localtestonly',gen_salt('bf')),true FROM party WHERE id IN (3,4);
INSERT INTO user_onboarding_progress(party_id,signup_completed_at) VALUES(4,now());
COMMIT;
