/*
  # COL only at government hospitals

  Private hospitals do not earn COL. Existing COL duty entries at private
  hospitals become Extra duty, keeping their date and the original reason in
  the details text, so no history is lost:
    extra_duty_type 'col'  ->  'Extra duty (was COL: <reason>)'

  COL leave entries at private hospitals are left unchanged (they still show
  as leave in the date-wise log).

  Safe to run more than once.
*/

UPDATE attendance a
SET extra_duty_type = 'Extra duty (was COL' || COALESCE(': ' || NULLIF(trim(a.col_reason), ''), '') || ')',
    col_reason = NULL
FROM hospitals h
WHERE h.id = a.hospital_id
  AND COALESCE(h.is_government, false) = false
  AND a.status = 'extra_duty'
  AND lower(trim(COALESCE(a.extra_duty_type, ''))) = 'col';
