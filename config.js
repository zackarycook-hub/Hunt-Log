// Public settings for this copy of Hunt Log. These keys are designed to be public:
// the Supabase anon key only works within the row-level security rules in schema.sql,
// The Mapbox key is not kept here; it lives in the app_config table (see schema.sql).
window.HUNTLOG_CONFIG = {
  supabaseUrl: 'https://isfuvmjxwjlswobysccj.supabase.co',
  supabaseAnonKey: 'sb_publishable_uLKwha2NEdFIhiNRkdXi1g_Pc1_9OTT',
  mapboxToken: ''  // leave empty: the app reads the Mapbox key from the app_config table after sign-in
};
