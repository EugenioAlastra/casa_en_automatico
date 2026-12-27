-- pg_net fuera del esquema público.
drop extension if exists pg_net;
create extension pg_net with schema extensions;
