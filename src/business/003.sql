ALTER TABLE accounts ADD COLUMN epoch int NOT NULL DEFAULT 1;
CREATE VIEW panel_zone AS SELECT coalesce(settings->>'zone','UTC') AS zone FROM business;
GRANT SELECT ON panel_zone TO crm_owner,crm_team;
CREATE VIEW team_members AS SELECT id,name,active,password IS NOT NULL AS activated FROM accounts;
GRANT SELECT ON team_members TO crm_owner;
