export interface TreeSpeciesDef {
  id: string;
  name: string;
  /** Holz beim Fällen (ausgewachsen) */
  wood: number;
  /** Verliert im Winter die Blätter */
  deciduous: boolean;
  /** Sekunden vom Setzling bis ausgewachsen */
  growTime: number;
}

export const TREE_SPECIES: Record<string, TreeSpeciesDef> = {
  oak: { id: 'oak', name: 'Eiche', wood: 6, deciduous: true, growTime: 600 },
  pine: { id: 'pine', name: 'Fichte', wood: 5, deciduous: false, growTime: 480 },
  birch: { id: 'birch', name: 'Birke', wood: 4, deciduous: true, growTime: 420 },
  cherry: { id: 'cherry', name: 'Kirschbaum', wood: 3, deciduous: true, growTime: 600 },
  maple: { id: 'maple', name: 'Ahorn', wood: 5, deciduous: true, growTime: 600 },
  willow: { id: 'willow', name: 'Weide', wood: 4, deciduous: true, growTime: 540 },
};

export const TREE_IDS = Object.keys(TREE_SPECIES);
