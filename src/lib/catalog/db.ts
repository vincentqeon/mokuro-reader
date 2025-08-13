import type { MokuroData, Volume } from '$lib/types';
import Dexie, { type Table } from 'dexie';

export interface Catalog {
  id: string;
  manga: Volume[];
}

export interface StagingVolume {
  id: string;
  files?: Record<string, File>;
  mokuroData?: MokuroData;
  volumeName?: string;
}

export class CatalogDexie extends Dexie {
  catalog!: Table<Catalog>;
  staging!: Table<StagingVolume>;

  constructor() {
    super('mokuro');
    this.version(1).stores({
      catalog: 'id, manga'
    });
    this.version(2).stores({
      staging: 'id'
    });
  }
}

export const db = new CatalogDexie();
