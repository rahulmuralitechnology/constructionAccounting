ALTER FUNCTION "public"."lw_search_companies"(uuid[], boolean[], boolean[], text, text, integer)
  SET plan_cache_mode = 'force_custom_plan';
