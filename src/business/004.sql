ALTER TABLE business ADD COLUMN mode text CHECK(mode IN ('test','live'));
ALTER TABLE messages ADD COLUMN channel text NOT NULL DEFAULT 'email';
ALTER TABLE messages ADD COLUMN state text NOT NULL DEFAULT 'simulated';
ALTER TABLE messages ADD COLUMN destination text;
ALTER TABLE messages ADD COLUMN received_at timestamptz;
CREATE INDEX pending_delivery ON messages(seq) WHERE state='queued';
GRANT UPDATE(state) ON messages TO crm_owner;
ALTER TABLE business ADD COLUMN ledger_id text;
ALTER TABLE business ADD COLUMN tenant_slug text;
-- A later opt-out must not prevent the dispatcher from marking an old send blocked.
-- The role only has UPDATE on state. The existing INSERT policy remains mandatory.
CREATE POLICY delivery_status ON messages FOR UPDATE TO crm_owner USING(true) WITH CHECK(true);
CREATE FUNCTION keep_opt_out() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF OLD.kind='Contacts' AND lower(OLD.data->>'Do Not Contact') IN ('true','1','yes')
    AND (NEW.data->>'Do Not Contact' IS DISTINCT FROM OLD.data->>'Do Not Contact'
    OR NEW.data->>'Email' IS DISTINCT FROM OLD.data->>'Email'
    OR NEW.data->>'Phone' IS DISTINCT FROM OLD.data->>'Phone')
 THEN RAISE EXCEPTION 'Consent protected'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER protect_opt_out BEFORE UPDATE ON records FOR EACH ROW EXECUTE FUNCTION keep_opt_out();
ALTER TABLE business ADD COLUMN channels_id text;
