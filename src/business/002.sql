CREATE TABLE monthly (period text PRIMARY KEY, used int NOT NULL CHECK(used BETWEEN 0 AND 500));
GRANT SELECT ON monthly TO crm_team,crm_owner;
CREATE TABLE messages (
 seq bigint GENERATED ALWAYS AS IDENTITY, delivery text PRIMARY KEY, contact text NOT NULL REFERENCES records(id),
 direction text NOT NULL CHECK(direction IN ('in','out')), body text NOT NULL, created timestamptz DEFAULT now()
);
ALTER TABLE messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE messages FORCE ROW LEVEL SECURITY;
CREATE POLICY conversation ON messages TO crm_owner,crm_team
 USING(EXISTS(SELECT 1 FROM records WHERE kind='Contacts' AND id=contact))
 WITH CHECK(EXISTS(SELECT 1 FROM records WHERE kind='Contacts' AND id=contact AND
   (direction='in' OR lower(data->>'Do Not Contact') NOT IN ('true','1','yes'))));
GRANT SELECT,INSERT ON messages TO crm_team,crm_owner;
-- AFTER INSERT never counts a delivery discarded by ON CONFLICT.
CREATE FUNCTION count_output() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
 IF NEW.direction='out' THEN
   INSERT INTO public.monthly VALUES(to_char(now() AT TIME ZONE 'UTC','YYYY-MM'),1)
   ON CONFLICT(period) DO UPDATE SET used=monthly.used+1 WHERE monthly.used<500;
   IF NOT FOUND THEN RAISE EXCEPTION 'Monthly limit'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER meter AFTER INSERT ON messages FOR EACH ROW EXECUTE FUNCTION count_output();
CREATE TABLE history (seq bigint GENERATED ALWAYS AS IDENTITY, module text NOT NULL, outcome text NOT NULL, created timestamptz DEFAULT now());
CREATE TABLE schedule (name text PRIMARY KEY, stamp timestamptz NOT NULL);
CREATE TABLE documents (number text PRIMARY KEY, pdf bytea NOT NULL);
GRANT SELECT,INSERT,UPDATE ON schedule,documents TO crm_owner;
GRANT SELECT,INSERT ON history TO crm_owner;
CREATE INDEX messages_contact ON messages(contact,seq);
CREATE INDEX history_module ON history(module,seq);
