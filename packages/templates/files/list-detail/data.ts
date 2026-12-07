export interface Line {
  id: string;
  name: string;
  from: string;
  to: string;
  next: number[]; // minutes until the next buses
}

export const LINES: Line[] = [
  { id: '4', name: 'Line 4', from: 'Kimironko', to: 'Nyabugogo', next: [6, 14, 22] },
  { id: '12', name: 'Line 12', from: 'Remera', to: 'Downtown', next: [3, 11, 19] },
  { id: '305', name: 'Line 305', from: 'Gisozi', to: 'Kicukiro Centre', next: [9, 24, 38] },
  { id: '21', name: 'Line 21', from: 'Kabuga', to: 'Nyabugogo', next: [15, 30, 45] },
];
