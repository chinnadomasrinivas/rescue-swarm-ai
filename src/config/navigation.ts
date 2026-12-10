import {
  Boxes, ClipboardList, FlaskConical, LayoutDashboard,
  Map, Network, Radio, Truck,
} from 'lucide-react';

export const navigation = [
  { path: '/', title: 'Command Center', icon: LayoutDashboard, description: 'Monitor response readiness and coordinate relief from one workspace.' },
  { path: '/disaster-map', title: 'Disaster Map', icon: Map, description: 'Review incident locations, relief hubs, and affected areas.' },
  { path: '/relief-requests', title: 'Relief Requests', icon: ClipboardList, description: 'Review and prioritize requests for emergency assistance.' },
  { path: '/inventory', title: 'Inventory Management', icon: Boxes, description: 'Track emergency supplies across warehouses and staging areas.' },
  { path: '/fleet', title: 'Fleet Management', icon: Truck, description: 'Monitor vehicle availability and deployment readiness.' },
  { path: '/ai-agents', title: 'AI Agent Control Center', icon: Network, description: 'Oversee the roles responsible for coordinating response decisions.' },
  { path: '/relief-operations', title: 'Relief Operations', icon: Radio, description: 'Follow relief missions from planning through delivery.' },
  { path: '/disaster-simulator', title: 'Disaster Simulator', icon: FlaskConical, description: 'Prepare and review scenarios for emergency response exercises.' },
] as const;
