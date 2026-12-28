CREATE ROLE crm_team NOLOGIN NOBYPASSRLS;
CREATE ROLE crm_owner NOLOGIN NOBYPASSRLS;
CREATE TABLE business (id boolean PRIMARY KEY DEFAULT true CHECK(id), brand jsonb NOT NULL, settings jsonb NOT NULL DEFAULT '{}');
CREATE TABLE accounts (
 id text PRIMARY KEY, email text UNIQUE NOT NULL, name text NOT NULL,
 invitation text UNIQUE, expires timestamptz, password text, active boolean NOT NULL DEFAULT true
);
CREATE TABLE records (
 seq bigint GENERATED ALWAYS AS IDENTITY, kind text NOT NULL, id text PRIMARY KEY,
 data jsonb NOT NULL, assigned text NOT NULL
);
CREATE INDEX records_by_kind ON records(kind,assigned);
CREATE UNIQUE INDEX contact_mail ON records(lower(data->>'Email')) WHERE kind='Contacts' AND data->>'Email'<>'';
CREATE UNIQUE INDEX contact_phone ON records((data->>'Phone')) WHERE kind='Contacts' AND data->>'Phone'<>'';

-- Resolve the parent under the caller's own policies. A guessed UUID grants no access.
CREATE FUNCTION assign_record() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE parent text; responsible text;
BEGIN
 IF TG_OP='UPDATE' AND OLD.kind<>NEW.kind THEN RAISE EXCEPTION 'Invalid type'; END IF;
 IF NEW.kind='Users' THEN NEW.assigned:=NEW.id;
 ELSIF NEW.kind='Stages' THEN NEW.assigned:='crm_owner';
 ELSE
   IF NEW.kind IN ('Leads','Deals','Appointments') THEN
     SELECT assigned INTO STRICT parent FROM records WHERE kind='Contacts' AND id=NEW.data->>'Contact';
   ELSIF NEW.kind IN ('Tasks','Notes') AND coalesce(NEW.data->>'Record','')<>'' THEN
     SELECT assigned INTO STRICT parent FROM records WHERE id=NEW.data->>'Record' AND lower(kind)=(NEW.data->>'About')||'s';
   END IF;
   responsible:=coalesce(nullif(NEW.data->>'Owner',''),nullif(NEW.data->>'Assignee',''),parent,current_user);
   NEW.assigned:=responsible;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER assignment BEFORE INSERT OR UPDATE ON records FOR EACH ROW EXECUTE FUNCTION assign_record();
ALTER TABLE records ENABLE ROW LEVEL SECURITY;
ALTER TABLE records FORCE ROW LEVEL SECURITY;
CREATE POLICY manage ON records TO crm_owner USING(true) WITH CHECK(true);
CREATE POLICY mine ON records FOR SELECT TO crm_team USING(assigned=current_user OR kind='Stages');
CREATE POLICY add_mine ON records FOR INSERT TO crm_team WITH CHECK(assigned=current_user AND kind NOT IN ('Users','Stages'));
CREATE POLICY edit_mine ON records FOR UPDATE TO crm_team USING(assigned=current_user AND kind NOT IN ('Users','Stages')) WITH CHECK(assigned=current_user);
GRANT SELECT,INSERT,UPDATE ON records TO crm_owner,crm_team;
GRANT SELECT,UPDATE ON business TO crm_owner;
CREATE TABLE actions (actor text DEFAULT current_user, key text, PRIMARY KEY(actor,key));
GRANT INSERT ON actions TO crm_owner,crm_team;
