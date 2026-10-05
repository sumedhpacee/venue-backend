-- PACEE-Venue Database Schema

CREATE TABLE users (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  phone character varying,
  created_at timestamp without time zone DEFAULT now(),
  firebase_uid text NOT NULL,
  email text,
  display_name text,
  photo_url text,
  provider text DEFAULT 'unknown'::text,
  email_verified boolean DEFAULT false,
  phone_verified boolean DEFAULT false,
  updated_at timestamp with time zone DEFAULT now(),
  onboarding_step integer NOT NULL DEFAULT 0,
  role character varying NOT NULL DEFAULT 'user'::character varying,
  deleted_at timestamp with time zone
);

CREATE TABLE sports (
  id integer NOT NULL DEFAULT nextval('sports_id_seq'::regclass),
  name text
);

CREATE TABLE venues (
  id integer NOT NULL DEFAULT nextval('venues_id_seq'::regclass),
  name text NOT NULL,
  images ARRAY,
  address text,
  location point NOT NULL,
  open_time time without time zone NOT NULL,
  close_time time without time zone NOT NULL,
  description text,
  created_at timestamp without time zone DEFAULT now(),
  city character varying NOT NULL,
  deleted_at timestamp without time zone,
  venue_type character varying NOT NULL DEFAULT 'both'::character varying,
  owner_id uuid,
  state text,
  phone text
);

CREATE TABLE venue_sports (
  venue_id integer NOT NULL,
  sport_id integer NOT NULL
);

CREATE TABLE venue_pricing (
  id integer NOT NULL DEFAULT nextval('venue_pricing_id_seq'::regclass),
  venue_id integer NOT NULL,
  start_time time without time zone NOT NULL,
  end_time time without time zone NOT NULL,
  price numeric NOT NULL
);

CREATE TABLE venue_feedback (
  id integer NOT NULL DEFAULT nextval('venue_feedback_id_seq'::regclass),
  venue_id integer NOT NULL,
  comment text,
  rating integer,
  created_at timestamp without time zone DEFAULT now()
);

CREATE TABLE bookings (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  venue_id integer NOT NULL,
  sport_id integer NOT NULL,
  booking_date date NOT NULL,
  start_time time without time zone NOT NULL,
  end_time time without time zone NOT NULL,
  price numeric NOT NULL,
  status character varying NOT NULL DEFAULT 'confirmed'::character varying,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  payment_status character varying NOT NULL DEFAULT 'pending'::character varying
);

CREATE TABLE venue_staff (
  id SERIAL PRIMARY KEY,
  venue_id INTEGER NOT NULL REFERENCES venues(id),
  name TEXT NOT NULL,
  role TEXT NOT NULL,
  phone TEXT,
  email TEXT,
  is_active BOOLEAN DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

