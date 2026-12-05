-- Canonical product catalog code generation. Kept separate from the retired
-- V3 catalog migration so the legacy product_stock model can generate SKUs
-- without creating or modifying any V3 tables.
CREATE SEQUENCE IF NOT EXISTS public.inventory_product_identifier_seq
  AS BIGINT
  START WITH 1
  INCREMENT BY 1
  NO MINVALUE
  NO MAXVALUE
  CACHE 1;
