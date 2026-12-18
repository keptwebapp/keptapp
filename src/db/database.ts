import Dexie, { type Table } from 'dexie';
import type { Item, Movement } from '../types';

export class KeptDB extends Dexie {
  items!: Table<Item, string>;
  movements!: Table<Movement, string>;

  constructor() {
    super('kept-db');
    this.version(1).stores({
      // Primary key first, then indexed fields
      items: 'id, name, archivedAt, updatedAt, realmId',
      movements: 'id, itemId, occurredAt, createdAt, reason, realmId, reversalOf',
    });
  }
}

export const db = new KeptDB();
