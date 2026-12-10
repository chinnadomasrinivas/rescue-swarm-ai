insert into public.disasters (id, name, latitude, longitude, severity, affected) values
  ('10000000-0000-4000-8000-000000000001', 'Malakpet', 17.378, 78.496, 'Critical', 4850),
  ('10000000-0000-4000-8000-000000000002', 'Chaderghat', 17.385, 78.486, 'Critical', 3620),
  ('10000000-0000-4000-8000-000000000003', 'Amberpet', 17.397, 78.516, 'Warning', 3210);

insert into public.warehouses (id, name, area) values
  ('20000000-0000-4000-8000-000000000001', 'Uppal staging hub', 'Uppal'),
  ('20000000-0000-4000-8000-000000000002', 'Malakpet medical depot', 'Malakpet');

insert into public.inventory (warehouse_id, name, unit, available, target) values
  ('20000000-0000-4000-8000-000000000001', 'Drinking water', 'bottles', 8400, 10000),
  ('20000000-0000-4000-8000-000000000001', 'Food kits', 'kits', 3200, 5000),
  ('20000000-0000-4000-8000-000000000001', 'Shelter kits', 'kits', 1850, 3000),
  ('20000000-0000-4000-8000-000000000002', 'Medical kits', 'kits', 360, 1200);

insert into public.vehicles (id, code, type, warehouse_id, condition) values
  ('30000000-0000-4000-8000-000000000001', 'HYD-BOAT-01', 'Rescue boats', '20000000-0000-4000-8000-000000000001', 'Ready'),
  ('30000000-0000-4000-8000-000000000002', 'HYD-AMB-01', 'Ambulances', '20000000-0000-4000-8000-000000000002', 'Ready'),
  ('30000000-0000-4000-8000-000000000003', 'HYD-TRUCK-01', 'Supply trucks', '20000000-0000-4000-8000-000000000001', 'Ready'),
  ('30000000-0000-4000-8000-000000000004', 'HYD-TRUCK-02', 'Supply trucks', '20000000-0000-4000-8000-000000000001', 'Ready'),
  ('30000000-0000-4000-8000-000000000005', 'HYD-BOAT-02', 'Rescue boats', '20000000-0000-4000-8000-000000000001', 'Maintenance');

insert into public.relief_requests (id, disaster_id, kind, priority, people, notes, status, created_at) values
  ('40000000-0000-4000-8000-000000000104', '10000000-0000-4000-8000-000000000001', 'Evacuation', 'Critical', 42, 'Residents stranded near the east bank crossing.', 'Assigned', '2026-12-10T09:42:00+05:30'),
  ('40000000-0000-4000-8000-000000000103', '10000000-0000-4000-8000-000000000002', 'Drinking water', 'High', 180, 'Community shelter water reserve is running low.', 'Pending', '2026-12-10T09:31:00+05:30'),
  ('40000000-0000-4000-8000-000000000102', '10000000-0000-4000-8000-000000000003', 'Medical supplies', 'High', 65, 'First-aid and oral rehydration supplies requested.', 'Pending', '2026-12-10T09:17:00+05:30'),
  ('40000000-0000-4000-8000-000000000101', '10000000-0000-4000-8000-000000000003', 'Food kits', 'Standard', 240, 'Meal packs delivered to the temporary shelter.', 'Delivered', '2026-12-10T08:40:00+05:30');

insert into public.routes (id, disaster_id, warehouse_id, name, distance_km) values
  ('50000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', 'East bank boat deployment', 8.6),
  ('50000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000001', 'Chaderghat shelter approach', 8.1),
  ('50000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000001', 'Amberpet northern approach', 5.4);

insert into public.deliveries (disaster_id, request_id, route_id, vehicle_id, name, lead, status) values
  ('10000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000104', '50000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000001', 'East bank evacuation', 'Water rescue crew', 'In progress'),
  ('10000000-0000-4000-8000-000000000002', '40000000-0000-4000-8000-000000000103', '50000000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000003', 'Shelter water delivery', 'Ground logistics crew', 'Planned'),
  ('10000000-0000-4000-8000-000000000003', '40000000-0000-4000-8000-000000000101', '50000000-0000-4000-8000-000000000003', '30000000-0000-4000-8000-000000000003', 'Temporary shelter resupply', 'Uppal depot team', 'Completed');

insert into public.alerts (disaster_id, title, severity, detail, occurred_at) values
  ('10000000-0000-4000-8000-000000000001', 'Riverbank evacuation requested', 'Critical', 'Water reached the lower access road. A boat crew was requested for the east bank.', '2026-12-10T09:42:00+05:30'),
  ('10000000-0000-4000-8000-000000000003', 'Road access restricted', 'Warning', 'Use the northern approach while the underpass is flooded.', '2026-12-10T09:28:00+05:30'),
  ('10000000-0000-4000-8000-000000000003', 'Shelter resupply completed', 'Stable', 'Food kits arrived at the temporary shelter.', '2026-12-10T09:14:00+05:30');

insert into public.agent_logs (disaster_id, name, status, detail, occurred_at) values
  ('10000000-0000-4000-8000-000000000003', 'Route Planning', 'Review', 'Flagged an alternate approach to the Amberpet shelter.', '2026-12-10T09:38:00+05:30'),
  ('10000000-0000-4000-8000-000000000003', 'Supply Coordination', 'Completed', 'Matched 240 food kits to the Amberpet shelter request.', '2026-12-10T09:21:00+05:30'),
  ('10000000-0000-4000-8000-000000000002', 'Weather Monitoring', 'Monitoring', 'Marked the Musi catchment for rainfall monitoring.', '2026-12-10T09:10:00+05:30');
