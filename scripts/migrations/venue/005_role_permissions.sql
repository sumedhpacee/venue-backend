-- VenueOS table role_permissions. Apply only to VENUE_DATABASE_URL.
-- Does not alter existing PACEE tables.

CREATE TABLE role_permissions (
  role_id uuid NOT NULL REFERENCES roles (id),
  permission_id uuid NOT NULL REFERENCES permissions (id),
  max_amount numeric(10, 2),
  PRIMARY KEY (role_id, permission_id)
);
