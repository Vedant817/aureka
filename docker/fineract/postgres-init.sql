-- Fineract expects its tenant database to exist before first boot
-- (it runs Liquibase migrations itself but does not create databases).
CREATE DATABASE fineract_default;
