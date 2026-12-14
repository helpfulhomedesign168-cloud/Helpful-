UPDATE invoices i
SET team = u.team, updated_at = now()
FROM users u
WHERE i.team IS NULL
  AND u.active = true
  AND u.name = i.supervisor_name
  AND u.role IN ('supervisor', 'head')
  AND u.team IN ('A', 'B', 'C');
