-- Canonical product catalog code generation. Kept separate from the retired
-- V3 catalog migration so the legacy product_stock model can generate SKUs
-- without creating or modifying any V3 tables.
--
-- The sequence is advanced past every existing numeric product-code suffix
-- before the API can generate another code. This is deliberately global
-- across category prefixes so an existing code can never be reissued merely
-- because a product belongs to a different category.
CREATE SEQUENCE IF NOT EXISTS public.inventory_product_identifier_seq
  AS BIGINT
  START WITH 1
  INCREMENT BY 1
  NO MINVALUE
  NO MAXVALUE
  CACHE 1;

DO $$
DECLARE
  max_existing_code NUMERIC;
BEGIN
  SELECT MAX((regexp_match(product_code, '([0-9]+)$'))[1]::NUMERIC)
    INTO max_existing_code
    FROM public.products
   WHERE product_code ~ '[0-9]+$';

  IF max_existing_code > 9223372036854775806 THEN
    RAISE EXCEPTION 'Existing product code suffix exceeds BIGINT sequence capacity';
  END IF;

  PERFORM setval(
    'public.inventory_product_identifier_seq'::regclass,
    GREATEST(COALESCE(max_existing_code, 1), 1)::BIGINT,
    max_existing_code IS NOT NULL
  );
END
$$;
